import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { aplicarValores, chaveDoRotulo, type DefinicaoCampo, TIPOS_DE_CAMPO } from "@/lib/campos";
import { falha, ok, type Resultado } from "@/lib/resultado";
import type { Trx } from "@/server/db/contexto";
import type { CampoDef, Entidade } from "@/server/db/tipos";
import { analisar, type Ctx, rodar } from "./base";
import { uuid } from "./esquemas";

// Campos personalizados: definição (só quem configura) e valores (quem trabalha).

const ENTIDADES = ["contato", "empresa", "negocio"] as const;
const TABELA_DA_ENTIDADE = { contato: "contatos", empresa: "empresas", negocio: "negocios" } as const;

export function paraDefinicao(c: CampoDef): DefinicaoCampo {
  return { id: c.id, chave: c.chave, rotulo: c.rotulo, tipo: c.tipo, opcoes: c.opcoes ?? [] };
}

export async function lerDefinicoes(
  trx: Trx,
  workspaceId: string,
  entidade: Entidade,
  comArquivados = false,
): Promise<CampoDef[]> {
  let q = trx
    .selectFrom("campos_def")
    .selectAll()
    .where("workspace_id", "=", workspaceId)
    .where("entidade", "=", entidade);
  if (!comArquivados) q = q.where("arquivado", "=", false);
  return q.orderBy("posicao").orderBy("criado_em").execute();
}

export function listarCampos(
  ctx: Ctx,
  entidade: Entidade,
  comArquivados = false,
): Promise<Resultado<CampoDef[]>> {
  return rodar(ctx, "trabalhar", "campos.listar", async (trx) =>
    ok(await lerDefinicoes(trx, ctx.workspaceId, entidade, comArquivados)),
  );
}

const opcoesTexto = z
  .string()
  .max(4000)
  .optional()
  .default("")
  .transform((t) =>
    [
      ...new Set(
        t
          .split(/\r?\n|;/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ].slice(0, 100),
  );

const novoCampo = z.object({
  entidade: z.enum(ENTIDADES),
  rotulo: z.string().trim().min(1).max(60),
  tipo: z.enum(TIPOS_DE_CAMPO),
  opcoes: opcoesTexto,
});

export function criarCampo(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string }>> {
  return rodar(ctx, "configurar", "campos.criar", async (trx) => {
    const v = analisar(novoCampo, entrada);
    if (!v.ok) return v.resultado;
    const { entidade, rotulo, tipo, opcoes } = v.data;
    if (tipo === "selecao" && opcoes.length === 0) return falha("dados_invalidos", ["opcoes"]);
    const chave = chaveDoRotulo(rotulo);
    const existe = await trx
      .selectFrom("campos_def")
      .select("id")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("entidade", "=", entidade)
      .where("chave", "=", chave)
      .executeTakeFirst();
    if (existe) return falha("campo_chave_em_uso");
    const posicao = await trx
      .selectFrom("campos_def")
      .select((eb) => eb.fn.coalesce(eb.fn.max("posicao"), eb.lit(0)).as("max"))
      .where("workspace_id", "=", ctx.workspaceId)
      .where("entidade", "=", entidade)
      .executeTakeFirstOrThrow();
    const linha = await trx
      .insertInto("campos_def")
      .values({
        workspace_id: ctx.workspaceId,
        entidade,
        chave,
        rotulo,
        tipo,
        opcoes: JSON.stringify(
          tipo === "selecao" ? opcoes.map((r) => ({ id: randomUUID().slice(0, 8), rotulo: r })) : [],
        ),
        posicao: Number(posicao.max) + 1,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return ok({ id: linha.id });
  });
}

const edicaoCampo = z.object({
  id: uuid,
  rotulo: z.string().trim().min(1).max(60),
  opcoesNovas: opcoesTexto,
  arquivado: z.boolean().optional(),
});

/** Renomeia, acrescenta opções (as antigas mantêm o id) e arquiva/desarquiva. A chave nunca muda. */
export function editarCampo(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "campos.editar", async (trx) => {
    const v = analisar(edicaoCampo, entrada);
    if (!v.ok) return v.resultado;
    const atual = await trx
      .selectFrom("campos_def")
      .selectAll()
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.id)
      .executeTakeFirst();
    if (!atual) return falha("nao_encontrado");
    const opcoes = [...(atual.opcoes ?? [])];
    for (const rotulo of v.data.opcoesNovas) {
      if (!opcoes.some((o) => o.rotulo === rotulo)) opcoes.push({ id: randomUUID().slice(0, 8), rotulo });
    }
    await trx
      .updateTable("campos_def")
      .set({
        rotulo: v.data.rotulo,
        opcoes: JSON.stringify(opcoes),
        arquivado: v.data.arquivado ?? atual.arquivado,
      })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.id)
      .execute();
    return ok(null);
  });
}

const obrigatoriedade = z.object({ campoId: uuid, etapaId: uuid, obrigatorio: z.boolean() });

export function definirObrigatorioNaEtapa(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "campos.obrigatorio", async (trx) => {
    const v = analisar(obrigatoriedade, entrada);
    if (!v.ok) return v.resultado;
    const { campoId, etapaId, obrigatorio } = v.data;
    const campo = await trx
      .selectFrom("campos_def")
      .select("entidade")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", campoId)
      .executeTakeFirst();
    if (!campo) return falha("nao_encontrado");
    if (campo.entidade !== "negocio") return falha("dados_invalidos", ["campoId"]);
    if (obrigatorio) {
      await trx
        .insertInto("campos_etapa")
        .values({ workspace_id: ctx.workspaceId, campo_id: campoId, etapa_id: etapaId, obrigatorio: true })
        .onConflict((oc) =>
          oc.columns(["workspace_id", "campo_id", "etapa_id"]).doUpdateSet({ obrigatorio: true }),
        )
        .execute();
    } else {
      await trx
        .deleteFrom("campos_etapa")
        .where("workspace_id", "=", ctx.workspaceId)
        .where("campo_id", "=", campoId)
        .where("etapa_id", "=", etapaId)
        .execute();
    }
    return ok(null);
  });
}

/** Campos de negócio obrigatórios numa etapa (só os não arquivados). */
export async function obrigatoriosDaEtapa(
  trx: Trx,
  workspaceId: string,
  etapaId: string,
): Promise<{ chave: string; rotulo: string }[]> {
  return trx
    .selectFrom("campos_etapa as ce")
    .innerJoin("campos_def as d", (j) =>
      j.onRef("d.id", "=", "ce.campo_id").onRef("d.workspace_id", "=", "ce.workspace_id"),
    )
    .select(["d.chave", "d.rotulo"])
    .where("ce.workspace_id", "=", workspaceId)
    .where("ce.etapa_id", "=", etapaId)
    .where("ce.obrigatorio", "=", true)
    .where("d.arquivado", "=", false)
    .execute();
}

export async function matrizObrigatorios(trx: Trx, workspaceId: string): Promise<Set<string>> {
  const linhas = await trx
    .selectFrom("campos_etapa")
    .select(["campo_id", "etapa_id"])
    .where("workspace_id", "=", workspaceId)
    .where("obrigatorio", "=", true)
    .execute();
  return new Set(linhas.map((l) => `${l.campo_id}:${l.etapa_id}`));
}

const valores = z.object({
  entidade: z.enum(ENTIDADES),
  id: uuid,
  valores: z.record(z.string(), z.unknown()),
});

export function salvarValoresDeCampos(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "trabalhar", "campos.valores", async (trx) => {
    const v = analisar(valores, entrada);
    if (!v.ok) return v.resultado;
    const tabela = TABELA_DA_ENTIDADE[v.data.entidade];
    const atual = await trx
      .selectFrom(tabela)
      .select("campos")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.id)
      .executeTakeFirst();
    if (!atual) return falha("nao_encontrado");
    const defs = (await lerDefinicoes(trx, ctx.workspaceId, v.data.entidade)).map(paraDefinicao);
    const r = aplicarValores(defs, atual.campos ?? {}, v.data.valores);
    if (!r.ok) return falha("dados_invalidos", r.invalidos);
    await trx
      .updateTable(tabela)
      .set({ campos: JSON.stringify(r.valores) })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.id)
      .execute();
    return ok(null);
  });
}

/** Chaves obrigatórias de uma etapa, para a tela marcar com asterisco. */
export function chavesObrigatoriasDaEtapa(ctx: Ctx, etapaId: string): Promise<Resultado<Set<string>>> {
  return rodar(ctx, "trabalhar", "campos.obrigatorios_da_etapa", async (trx) => {
    const v = analisar(uuid, etapaId);
    if (!v.ok) return ok(new Set<string>());
    return ok(new Set((await obrigatoriosDaEtapa(trx, ctx.workspaceId, v.data)).map((o) => o.chave)));
  });
}

/** Pares "campoId:etapaId" obrigatórios, para a matriz da tela de campos. */
export function lerMatrizObrigatorios(ctx: Ctx): Promise<Resultado<Set<string>>> {
  return rodar(ctx, "configurar", "campos.matriz", async (trx) =>
    ok(await matrizObrigatorios(trx, ctx.workspaceId)),
  );
}
