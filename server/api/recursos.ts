import "server-only";
import { z } from "zod";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { obterContato, salvarContato } from "@/server/crm/contatos";
import { POR_PAGINA } from "@/server/crm/esquemas";
import { fecharNegocio, moverNegocio, obterNegocio, salvarNegocio } from "@/server/crm/negocios";
import type { Contato, Negocio } from "@/server/db/tipos";

// O que a API v1 faz além de chamar as funções da tela: formato público estável (snake_case, sem campo
// interno) e o PATCH parcial (só muda o que veio). As regras de negócio são as mesmas da tela.

export function contatoParaApi(c: Contato) {
  return {
    id: c.id,
    nome: c.nome,
    telefone: c.telefone,
    email: c.email,
    origem: c.origem,
    etiquetas: c.etiquetas ?? [],
    empresa_id: c.empresa_id,
    notas: c.notas,
    campos: c.campos ?? {},
    criado_em: new Date(c.criado_em).toISOString(),
    atualizado_em: new Date(c.atualizado_em).toISOString(),
  };
}

export function negocioParaApi(n: Negocio) {
  return {
    id: n.id,
    titulo: n.titulo,
    valor_centavos: Number(n.valor_centavos),
    status: n.status,
    funil_id: n.funil_id,
    etapa_id: n.etapa_id,
    contato_id: n.contato_id,
    empresa_id: n.empresa_id,
    responsavel_id: n.responsavel_id,
    previsao_fechamento: n.previsao_fechamento ? String(n.previsao_fechamento) : null,
    motivo_perda: n.motivo_perda,
    fechado_em: n.fechado_em ? new Date(n.fechado_em).toISOString() : null,
    campos: n.campos ?? {},
    criado_em: new Date(n.criado_em).toISOString(),
  };
}

const CAMPOS_CONTATO = ["nome", "telefone", "email", "empresaId", "origem", "notas", "etiquetas"] as const;

/** PATCH de contato: lê o atual, troca só o que veio e salva pela mesma função da tela. */
export async function atualizarContato(ctx: Ctx, id: string, corpo: Record<string, unknown>) {
  const atual = await obterContato(ctx, id);
  if (!atual.ok) return atual;
  const c = atual.data.contato;
  const base: Record<string, unknown> = {
    nome: c.nome,
    telefone: c.telefone,
    email: c.email,
    empresaId: c.empresa_id,
    origem: c.origem,
    notas: c.notas,
  };
  for (const k of CAMPOS_CONTATO) if (k in corpo) base[k] = corpo[k];
  const r = await salvarContato(ctx, { ...base, id });
  if (!r.ok) return r;
  const depois = await obterContato(ctx, id);
  return depois.ok ? ok(contatoParaApi(depois.data.contato)) : depois;
}

const CAMPOS_NEGOCIO = ["titulo", "valor", "contatoId", "empresaId", "responsavelId", "previsaoFechamento"] as const;

/** PATCH de negócio, em ordem: dados, depois etapa (etapaId), depois resultado (status + motivo). */
export async function atualizarNegocio(ctx: Ctx, id: string, corpo: Record<string, unknown>) {
  const atual = await obterNegocio(ctx, id);
  if (!atual.ok) return atual;
  const n = atual.data.negocio;
  if (CAMPOS_NEGOCIO.some((k) => k in corpo)) {
    const base: Record<string, unknown> = {
      titulo: n.titulo,
      valor: Number(n.valor_centavos) / 100,
      contatoId: n.contato_id,
      empresaId: n.empresa_id,
      responsavelId: n.responsavel_id,
      previsaoFechamento: n.previsao_fechamento ? String(n.previsao_fechamento) : null,
    };
    for (const k of CAMPOS_NEGOCIO) if (k in corpo) base[k] = corpo[k];
    const r = await salvarNegocio(ctx, { ...base, id });
    if (!r.ok) return r;
  }
  if ("etapaId" in corpo) {
    const r = await moverNegocio(ctx, { id, etapaId: corpo.etapaId });
    if (!r.ok) return r;
  }
  if ("status" in corpo) {
    const r = await fecharNegocio(ctx, { id, resultado: corpo.status, motivo: corpo.motivo ?? "" });
    if (!r.ok) return r;
  }
  const depois = await obterNegocio(ctx, id);
  return depois.ok ? ok(negocioParaApi(depois.data.negocio)) : depois;
}

const filtroNegocios = z.object({
  funil_id: z.string().uuid().optional(),
  etapa_id: z.string().uuid().optional(),
  contato_id: z.string().uuid().optional(),
  status: z.enum(["aberto", "ganho", "perdido"]).optional(),
  pagina: z.coerce.number().int().min(1).max(10_000).optional().default(1),
});

export function listarNegociosApi(
  ctx: Ctx,
  entrada: unknown,
): Promise<Resultado<{ itens: ReturnType<typeof negocioParaApi>[]; temMais: boolean; pagina: number }>> {
  return rodar(ctx, "trabalhar", "api.negocios", async (trx) => {
    const v = analisar(filtroNegocios, entrada);
    if (!v.ok) return v.resultado;
    const f = v.data;
    let q = trx.selectFrom("negocios").selectAll().where("workspace_id", "=", ctx.workspaceId);
    if (f.funil_id) q = q.where("funil_id", "=", f.funil_id);
    if (f.etapa_id) q = q.where("etapa_id", "=", f.etapa_id);
    if (f.contato_id) q = q.where("contato_id", "=", f.contato_id);
    if (f.status) q = q.where("status", "=", f.status);
    const linhas = await q
      .orderBy("criado_em", "desc")
      .orderBy("id")
      .limit(POR_PAGINA + 1)
      .offset((f.pagina - 1) * POR_PAGINA)
      .execute();
    return ok({
      itens: linhas.slice(0, POR_PAGINA).map(negocioParaApi),
      temMais: linhas.length > POR_PAGINA,
      pagina: f.pagina,
    });
  });
}

export function espacoDaChave(ctx: Ctx): Promise<Resultado<{ espaco_id: string; nome: string }>> {
  return rodar(ctx, "trabalhar", "api.eu", async (trx) => {
    const w = await trx.selectFrom("workspaces").select(["id", "nome"]).where("id", "=", ctx.workspaceId).executeTakeFirst();
    return w ? ok({ espaco_id: w.id, nome: w.nome }) : falha("nao_encontrado");
  });
}
