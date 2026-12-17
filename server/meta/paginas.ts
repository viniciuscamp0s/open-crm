import "server-only";
import { z } from "zod";
import { ABERTURA_PADRAO, validarFrases } from "@/lib/meta/abertura";
import { pode } from "@/lib/papeis";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { cifrar, decifrar } from "@/server/cifra";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { textoObrigatorio, textoOpcional, uuid, uuidOpcional } from "@/server/crm/esquemas";
import type { Trx } from "@/server/db/contexto";
import type { EstadoMetaCadastro, MetaPagina } from "@/server/db/tipos";
import { assinarPagina, conferirToken, ErroGraph } from "./graph";

const pageId = z.string().regex(/^[0-9]{5,30}$/);
const frases = z.array(z.string()).min(1).max(3);

const dadosCriar = z.object({
  pageId,
  nome: textoObrigatorio(120),
  token: z.string().trim().min(1).max(1000),
  etapaId: uuidOpcional,
});

const dadosAtualizar = z.object({
  id: uuid,
  nome: textoOpcional(120),
  etapaId: uuidOpcional,
  abertura: frases,
  abrir: z.boolean(),
});

async function destino(
  trx: Trx,
  workspaceId: string,
  etapaId: string | null,
): Promise<{ funilId: string | null; etapaId: string | null } | null> {
  if (!etapaId) return { funilId: null, etapaId: null };
  const etapa = await trx
    .selectFrom("etapas")
    .select("funil_id")
    .where("workspace_id", "=", workspaceId)
    .where("id", "=", etapaId)
    .executeTakeFirst();
  return etapa ? { funilId: etapa.funil_id, etapaId } : null;
}

function falhaGraph(erro: unknown): Resultado<never> {
  return erro instanceof ErroGraph && erro.codigo === 190 ? falha("meta_token_invalido") : falha("meta_token_invalido");
}

export type PaginaMetaNaTela = Omit<MetaPagina, "token_cifrado">;
export type CadastroMetaNaTela = {
  id: string;
  estado: EstadoMetaCadastro;
  motivo: string | null;
  criadoNaMeta: Date | null;
  tentativaEm: Date | null;
  abertoEm: Date | null;
  contatoId: string | null;
};

export function listarPaginas(ctx: Ctx): Promise<Resultado<PaginaMetaNaTela[]>> {
  return rodar(ctx, "configurar", "meta.listar", async (trx) => {
    const paginas = await trx
      .selectFrom("meta_paginas")
      .select([
        "id", "workspace_id", "page_id", "nome", "funil_id", "etapa_id", "origem", "ligado", "ligado_desde",
        "abertura", "abrir", "freio_em", "falhas_seguidas", "criado_em", "atualizado_em",
      ])
      .where("workspace_id", "=", ctx.workspaceId)
      .orderBy("criado_em")
      .execute();
    return ok(paginas);
  });
}

export function listarUltimosCadastros(ctx: Ctx): Promise<Resultado<CadastroMetaNaTela[]>> {
  return rodar(ctx, "configurar", "meta.cadastros", async (trx) => {
    const linhas = await trx
      .selectFrom("meta_cadastros")
      .select(["id", "estado", "motivo", "criado_na_meta", "tentativa_em", "aberto_em", "contato_id"])
      .where("workspace_id", "=", ctx.workspaceId)
      .orderBy("criado_em", "desc")
      .limit(30)
      .execute();
    return ok(linhas.map((l) => ({
      id: l.id,
      estado: l.estado,
      motivo: l.motivo,
      criadoNaMeta: l.criado_na_meta ? new Date(l.criado_na_meta) : null,
      tentativaEm: l.tentativa_em ? new Date(l.tentativa_em) : null,
      abertoEm: l.aberto_em ? new Date(l.aberto_em) : null,
      contatoId: l.contato_id,
    })));
  });
}

export async function criarPagina(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string }>> {
  if (!pode(ctx.papel, "configurar")) return falha("sem_permissao");
  const v = analisar(dadosCriar, entrada);
  if (!v.ok) return v.resultado;
  try {
    await conferirToken(v.data.pageId, v.data.token);
  } catch (erro) {
    return falhaGraph(erro);
  }
  return rodar(ctx, "configurar", "meta.criar", async (trx) => {
    const d = await destino(trx, ctx.workspaceId, v.data.etapaId);
    if (!d) return falha("nao_encontrado", ["etapaId"]);
    const nova = await trx
      .insertInto("meta_paginas")
      .values({
        workspace_id: ctx.workspaceId,
        page_id: v.data.pageId,
        nome: v.data.nome,
        token_cifrado: cifrar(v.data.token),
        funil_id: d.funilId,
        etapa_id: d.etapaId,
        abertura: ABERTURA_PADRAO,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return ok(nova);
  });
}

export function atualizarPagina(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "meta.atualizar", async (trx) => {
    const v = analisar(dadosAtualizar, entrada);
    if (!v.ok) return v.resultado;
    if (!validarFrases(v.data.abertura)) return falha("meta_frases_invalidas", ["abertura"]);
    const d = await destino(trx, ctx.workspaceId, v.data.etapaId);
    if (!d) return falha("nao_encontrado", ["etapaId"]);
    const r = await trx
      .updateTable("meta_paginas")
      .set({ nome: v.data.nome, funil_id: d.funilId, etapa_id: d.etapaId, abertura: v.data.abertura, abrir: v.data.abrir })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.id)
      .executeTakeFirst();
    return Number(r.numUpdatedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}

export function ligarPagina(ctx: Ctx, entrada: unknown, agora: Date = new Date()): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "meta.ligar", async (trx) => {
    const v = analisar(z.object({ id: uuid, ligado: z.boolean() }), entrada);
    if (!v.ok) return v.resultado;
    const atual = await trx
      .selectFrom("meta_paginas")
      .select("ligado")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.id)
      .executeTakeFirst();
    if (!atual) return falha("nao_encontrado");
    await trx
      .updateTable("meta_paginas")
      .set({ ligado: v.data.ligado, ...(v.data.ligado && !atual.ligado ? { ligado_desde: agora } : {}) })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.id)
      .execute();
    return ok(null);
  });
}

async function tokenDaPagina(ctx: Ctx, id: unknown): Promise<Resultado<{ id: string; pageId: string; token: string }>> {
  return rodar(ctx, "configurar", "meta.token", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const p = await trx
      .selectFrom("meta_paginas")
      .select(["id", "page_id", "token_cifrado"])
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    if (!p) return falha("nao_encontrado");
    return ok({ id: p.id, pageId: p.page_id, token: decifrar(p.token_cifrado) });
  });
}

export async function trocarToken(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  if (!pode(ctx.papel, "configurar")) return falha("sem_permissao");
  const v = analisar(z.object({ id: uuid, token: z.string().trim().min(1).max(1000) }), entrada);
  if (!v.ok) return v.resultado;
  const p = await tokenDaPagina(ctx, v.data.id);
  if (!p.ok) return p;
  try {
    await conferirToken(p.data.pageId, v.data.token);
  } catch (erro) {
    return falhaGraph(erro);
  }
  return rodar(ctx, "configurar", "meta.token", async (trx) => {
    await trx
      .updateTable("meta_paginas")
      .set({ token_cifrado: cifrar(v.data.token) })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", p.data.id)
      .execute();
    return ok(null);
  });
}

export async function assinarPaginaNoApp(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  const p = await tokenDaPagina(ctx, id);
  if (!p.ok) return p;
  try {
    await assinarPagina(p.data.pageId, p.data.token);
    return ok(null);
  } catch (erro) {
    return falhaGraph(erro);
  }
}

export function soltarFreio(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "meta.freio", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const r = await trx
      .updateTable("meta_paginas")
      .set({ falhas_seguidas: 0, freio_em: null })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    return Number(r.numUpdatedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}

export function excluirPagina(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "meta.excluir", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const r = await trx
      .deleteFrom("meta_paginas")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    return Number(r.numDeletedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}
