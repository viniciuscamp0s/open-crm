import "server-only";
import { sql } from "kysely";
import { z } from "zod";
import { lerCsv } from "@/lib/csv";
import {
  ENTIDADES_IMPORTAVEIS,
  LINHAS_MAXIMAS,
  type LinhaPlanejada,
  planejarImportacao,
} from "@/lib/importacao";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { normalizarBusca } from "@/lib/texto";
import type { Trx } from "@/server/db/contexto";
import { analisar, type Ctx, rodar } from "./base";
import { lerDefinicoes, paraDefinicao } from "./campos";
import { fimDaColuna } from "./negocios";

// Importação de planilha. Toda a planilha roda numa transação: ou entram todas as linhas válidas, ou,
// se algo inesperado quebrar, nada entra. Linha inválida não derruba as outras: vira item do relatório.

export const BYTES_MAXIMOS_CSV = 2 * 1024 * 1024;

export type ResultadoLinha = { linha: number; situacao: "criado" | "atualizado" | "erro"; detalhe?: string };
export type RelatorioImportacao = {
  criados: number;
  atualizados: number;
  erros: number;
  linhas: ResultadoLinha[];
};

const pedido = z.object({
  entidade: z.enum(ENTIDADES_IMPORTAVEIS),
  csv: z.string().max(BYTES_MAXIMOS_CSV),
  mapeamento: z.record(z.string().regex(/^\d+$/), z.string().max(60)),
});

export function importarPlanilha(ctx: Ctx, entrada: unknown): Promise<Resultado<RelatorioImportacao>> {
  return rodar(ctx, "importar", "importar.planilha", async (trx) => {
    const v = analisar(pedido, entrada);
    if (!v.ok) {
      const tamanho = (entrada as { csv?: unknown })?.csv;
      return typeof tamanho === "string" && tamanho.length > BYTES_MAXIMOS_CSV
        ? falha("arquivo_grande")
        : v.resultado;
    }
    const tabela = lerCsv(v.data.csv);
    if (tabela.linhas.length === 0) return falha("importacao_vazia");
    if (tabela.linhas.length > LINHAS_MAXIMAS) return falha("importacao_grande");
    const defs = (await lerDefinicoes(trx, ctx.workspaceId, v.data.entidade)).map(paraDefinicao);
    const mapa = Object.fromEntries(Object.entries(v.data.mapeamento).map(([k, d]) => [Number(k), d]));
    const plano = planejarImportacao(tabela, v.data.entidade, mapa, defs);
    const gravar = { contato: gravarContato, empresa: gravarEmpresa, negocio: gravarNegocio }[
      v.data.entidade
    ];
    const cache: Cache = { empresas: new Map(), etapas: null };
    const linhas: ResultadoLinha[] = [];
    for (const item of plano) {
      if (!item.ok) {
        linhas.push({ linha: item.linha, situacao: "erro", detalhe: item.erro });
        continue;
      }
      // Cada linha num savepoint: erro do banco numa linha (duplicado, valor fora do limite) não desfaz as outras.
      const sp = `linha_${item.linha}`;
      await sql`savepoint ${sql.raw(sp)}`.execute(trx);
      try {
        linhas.push(await gravar(trx, ctx, item, cache));
        await sql`release savepoint ${sql.raw(sp)}`.execute(trx);
      } catch {
        await sql`rollback to savepoint ${sql.raw(sp)}`.execute(trx);
        linhas.push({
          linha: item.linha,
          situacao: "erro",
          detalhe: "o banco recusou a linha (dado duplicado ou fora do limite)",
        });
      }
    }
    return ok({
      criados: linhas.filter((l) => l.situacao === "criado").length,
      atualizados: linhas.filter((l) => l.situacao === "atualizado").length,
      erros: linhas.filter((l) => l.situacao === "erro").length,
      linhas,
    });
  });
}

type LinhaOk = Extract<LinhaPlanejada, { ok: true }>;
type Cache = {
  empresas: Map<string, string>;
  etapas: { id: string; funil_id: string; nome_busca: string }[] | null;
};
const texto = (v: string | number | null | undefined) => (v === null || v === undefined ? null : String(v));

async function empresaPorNome(trx: Trx, ctx: Ctx, nome: string | null, cache: Cache): Promise<string | null> {
  if (!nome) return null;
  const chave = normalizarBusca(nome);
  const emCache = cache.empresas.get(chave);
  if (emCache) return emCache;
  const existente = await trx
    .selectFrom("empresas")
    .select("id")
    .where("workspace_id", "=", ctx.workspaceId)
    .where("nome_busca", "=", chave)
    .executeTakeFirst();
  const id =
    existente?.id ??
    (
      await trx
        .insertInto("empresas")
        .values({ workspace_id: ctx.workspaceId, nome, nome_busca: chave, criado_por: ctx.userId })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
  cache.empresas.set(chave, id);
  return id;
}

async function contatoExistente(trx: Trx, ws: string, telefone: string | null, email: string | null) {
  if (telefone) {
    const porTelefone = await trx
      .selectFrom("contatos")
      .select(["id", "campos"])
      .where("workspace_id", "=", ws)
      .where("telefone", "=", telefone)
      .executeTakeFirst();
    if (porTelefone) return porTelefone;
  }
  if (email) {
    return trx
      .selectFrom("contatos")
      .select(["id", "campos"])
      .where("workspace_id", "=", ws)
      .where("email", "=", email)
      .orderBy("criado_em")
      .executeTakeFirst();
  }
  return undefined;
}

/** Contato: duplicado por telefone ou, sem telefone, por e-mail. O que já existe é completado, não apagado. */
async function gravarContato(trx: Trx, ctx: Ctx, item: LinhaOk, cache: Cache): Promise<ResultadoLinha> {
  const f = item.fixos;
  const nome = texto(f.nome) ?? "";
  const telefone = texto(f.telefone);
  const email = texto(f.email);
  const empresaId = await empresaPorNome(trx, ctx, texto(f.empresa), cache);
  const existente = await contatoExistente(trx, ctx.workspaceId, telefone, email);
  const dados = {
    nome,
    nome_busca: normalizarBusca(nome),
    ...(telefone ? { telefone } : {}),
    ...(email ? { email } : {}),
    ...(empresaId ? { empresa_id: empresaId } : {}),
    ...(f.origem ? { origem: texto(f.origem) } : {}),
    ...(f.notas ? { notas: texto(f.notas) } : {}),
  };
  if (existente) {
    await trx
      .updateTable("contatos")
      .set({ ...dados, campos: JSON.stringify({ ...(existente.campos ?? {}), ...item.campos }) })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", existente.id)
      .execute();
    return { linha: item.linha, situacao: "atualizado" };
  }
  await trx
    .insertInto("contatos")
    .values({
      ...dados,
      workspace_id: ctx.workspaceId,
      campos: JSON.stringify(item.campos),
      criado_por: ctx.userId,
      origem: texto(f.origem) ?? "importação",
    })
    .execute();
  return { linha: item.linha, situacao: "criado" };
}

/** Empresa: duplicada pelo nome (sem acento e sem caixa). */
async function gravarEmpresa(trx: Trx, ctx: Ctx, item: LinhaOk): Promise<ResultadoLinha> {
  const f = item.fixos;
  const nome = texto(f.nome) ?? "";
  const nome_busca = normalizarBusca(nome);
  const dados = {
    nome,
    nome_busca,
    ...(f.site ? { site: texto(f.site) } : {}),
    ...(f.telefone ? { telefone: texto(f.telefone) } : {}),
    ...(f.email ? { email: texto(f.email) } : {}),
    ...(f.notas ? { notas: texto(f.notas) } : {}),
  };
  const existente = await trx
    .selectFrom("empresas")
    .select(["id", "campos"])
    .where("workspace_id", "=", ctx.workspaceId)
    .where("nome_busca", "=", nome_busca)
    .executeTakeFirst();
  if (existente) {
    await trx
      .updateTable("empresas")
      .set({ ...dados, campos: JSON.stringify({ ...(existente.campos ?? {}), ...item.campos }) })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", existente.id)
      .execute();
    return { linha: item.linha, situacao: "atualizado" };
  }
  await trx
    .insertInto("empresas")
    .values({
      ...dados,
      workspace_id: ctx.workspaceId,
      campos: JSON.stringify(item.campos),
      criado_por: ctx.userId,
    })
    .execute();
  return { linha: item.linha, situacao: "criado" };
}

/** Negócio: sempre criado. Etapa pelo nome (qualquer funil; sem nome, a primeira do funil padrão). */
async function gravarNegocio(trx: Trx, ctx: Ctx, item: LinhaOk, cache: Cache): Promise<ResultadoLinha> {
  const f = item.fixos;
  cache.etapas ??= (
    await trx
      .selectFrom("etapas as e")
      .innerJoin("funis as fu", (j) =>
        j.onRef("fu.id", "=", "e.funil_id").onRef("fu.workspace_id", "=", "e.workspace_id"),
      )
      .select(["e.id", "e.funil_id", "e.nome", "fu.padrao"])
      .where("e.workspace_id", "=", ctx.workspaceId)
      .orderBy("fu.padrao", "desc")
      .orderBy("fu.posicao")
      .orderBy("e.posicao")
      .execute()
  ).map((e) => ({ id: e.id, funil_id: e.funil_id, nome_busca: normalizarBusca(e.nome) }));
  const nomeEtapa = texto(f.etapa);
  const etapa = nomeEtapa
    ? cache.etapas.find((e) => e.nome_busca === normalizarBusca(nomeEtapa))
    : cache.etapas[0];
  if (!etapa)
    return { linha: item.linha, situacao: "erro", detalhe: `etapa não encontrada: ${nomeEtapa ?? ""}` };
  const empresaId = await empresaPorNome(trx, ctx, texto(f.empresa), cache);
  let contatoId: string | null = null;
  const tel = texto(f.contato_telefone);
  const email = texto(f.contato_email);
  const contato = await contatoExistente(trx, ctx.workspaceId, tel, email);
  if (contato) contatoId = contato.id;
  else if (f.contato_nome || tel || email) {
    const nome = texto(f.contato_nome) ?? tel ?? email ?? "Contato";
    contatoId = (
      await trx
        .insertInto("contatos")
        .values({
          workspace_id: ctx.workspaceId,
          nome,
          nome_busca: normalizarBusca(nome),
          telefone: tel,
          email,
          empresa_id: empresaId,
          origem: "importação",
          criado_por: ctx.userId,
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
  }
  await trx
    .insertInto("negocios")
    .values({
      workspace_id: ctx.workspaceId,
      titulo: texto(f.titulo) ?? "",
      valor_centavos: Number(f.valor ?? 0),
      funil_id: etapa.funil_id,
      etapa_id: etapa.id,
      contato_id: contatoId,
      empresa_id: empresaId,
      previsao_fechamento: texto(f.previsao),
      campos: JSON.stringify(item.campos),
      posicao: await fimDaColuna(trx, ctx.workspaceId, etapa.id),
      criado_por: ctx.userId,
    })
    .execute();
  return { linha: item.linha, situacao: "criado" };
}
