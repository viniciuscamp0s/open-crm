import "server-only";
import { z } from "zod";
import { falha, ok, type Resultado } from "@/lib/resultado";
import type { Trx } from "@/server/db/contexto";
import type { Etapa, Funil } from "@/server/db/tipos";
import { analisar, type Ctx, rodar } from "./base";
import { textoObrigatorio, uuid, uuidOpcional } from "./esquemas";

// Funis e etapas. Toda instalação nasce com um funil padrão (semearFunilPadrao), editável depois.

export const ETAPAS_INICIAIS = [
  { nome: "Entrada", cor: "#64748b", probabilidade: 10 },
  { nome: "Qualificação", cor: "#0ea5e9", probabilidade: 25 },
  { nome: "Proposta enviada", cor: "#8b5cf6", probabilidade: 50 },
  { nome: "Negociação", cor: "#f59e0b", probabilidade: 75 },
  { nome: "Fechamento", cor: "#16a34a", probabilidade: 90 },
];

export async function semearFunilPadrao(trx: Trx, workspaceId: string): Promise<string> {
  const funil = await trx
    .insertInto("funis")
    .values({ workspace_id: workspaceId, nome: "Vendas", padrao: true, posicao: 1 })
    .returning("id")
    .executeTakeFirstOrThrow();
  await trx
    .insertInto("etapas")
    .values(
      ETAPAS_INICIAIS.map((e, i) => ({
        ...e,
        workspace_id: workspaceId,
        funil_id: funil.id,
        posicao: i + 1,
      })),
    )
    .execute();
  return funil.id;
}

export type FunilComEtapas = Funil & { etapas: Etapa[] };

export async function lerFunis(trx: Trx, workspaceId: string): Promise<FunilComEtapas[]> {
  const funis = await trx
    .selectFrom("funis")
    .selectAll()
    .where("workspace_id", "=", workspaceId)
    .orderBy("posicao")
    .orderBy("criado_em")
    .execute();
  const etapas = await trx
    .selectFrom("etapas")
    .selectAll()
    .where("workspace_id", "=", workspaceId)
    .orderBy("posicao")
    .execute();
  return funis.map((f) => ({ ...f, etapas: etapas.filter((e) => e.funil_id === f.id) }));
}

export function listarFunis(ctx: Ctx): Promise<Resultado<FunilComEtapas[]>> {
  return rodar(ctx, "trabalhar", "funis.listar", async (trx) => ok(await lerFunis(trx, ctx.workspaceId)));
}

const dadosFunil = z.object({ id: uuidOpcional, nome: textoObrigatorio(80), padrao: z.boolean().optional() });

export function salvarFunil(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string }>> {
  return rodar(ctx, "configurar", "funis.salvar", async (trx) => {
    const v = analisar(dadosFunil, entrada);
    if (!v.ok) return v.resultado;
    const { id, nome, padrao } = v.data;
    if (padrao) {
      await trx
        .updateTable("funis")
        .set({ padrao: false })
        .where("workspace_id", "=", ctx.workspaceId)
        .where("padrao", "=", true)
        .execute();
    }
    if (id) {
      const r = await trx
        .updateTable("funis")
        .set({ nome, ...(padrao ? { padrao: true } : {}) })
        .where("workspace_id", "=", ctx.workspaceId)
        .where("id", "=", id)
        .executeTakeFirst();
      return Number(r.numUpdatedRows) === 1 ? ok({ id }) : falha("nao_encontrado");
    }
    const existentes = await lerFunis(trx, ctx.workspaceId);
    const novo = await trx
      .insertInto("funis")
      .values({
        workspace_id: ctx.workspaceId,
        nome,
        padrao: padrao || existentes.length === 0,
        posicao: existentes.length + 1,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await trx
      .insertInto("etapas")
      .values({ workspace_id: ctx.workspaceId, funil_id: novo.id, nome: "Entrada", posicao: 1 })
      .execute();
    return ok({ id: novo.id });
  });
}

export function excluirFunil(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "funis.excluir", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const funil = await trx
      .selectFrom("funis")
      .select(["id", "padrao"])
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    if (!funil) return falha("nao_encontrado");
    if (funil.padrao) return falha("funil_padrao");
    const temNegocio = await trx
      .selectFrom("negocios")
      .select("id")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("funil_id", "=", funil.id)
      .limit(1)
      .executeTakeFirst();
    if (temNegocio) return falha("funil_com_negocios");
    await trx
      .deleteFrom("funis")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", funil.id)
      .execute();
    return ok(null);
  });
}

const dadosEtapa = z.object({
  id: uuidOpcional,
  funilId: uuid,
  nome: textoObrigatorio(60),
  cor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .transform((c) => c.toLowerCase()),
  prazoDias: z
    .union([z.coerce.number().int().min(1).max(365), z.literal(""), z.null()])
    .optional()
    .transform((v) => (typeof v === "number" ? v : null)),
  probabilidade: z.coerce.number().int().min(0).max(100),
});

export function salvarEtapa(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string }>> {
  return rodar(ctx, "configurar", "etapas.salvar", async (trx) => {
    const v = analisar(dadosEtapa, entrada);
    if (!v.ok) return v.resultado;
    const d = v.data;
    const valores = { nome: d.nome, cor: d.cor, prazo_dias: d.prazoDias, probabilidade: d.probabilidade };
    if (d.id) {
      const r = await trx
        .updateTable("etapas")
        .set(valores)
        .where("workspace_id", "=", ctx.workspaceId)
        .where("funil_id", "=", d.funilId)
        .where("id", "=", d.id)
        .executeTakeFirst();
      return Number(r.numUpdatedRows) === 1 ? ok({ id: d.id }) : falha("nao_encontrado");
    }
    const ultima = await trx
      .selectFrom("etapas")
      .select((eb) => eb.fn.coalesce(eb.fn.max("posicao"), eb.lit(0)).as("max"))
      .where("workspace_id", "=", ctx.workspaceId)
      .where("funil_id", "=", d.funilId)
      .executeTakeFirstOrThrow();
    const nova = await trx
      .insertInto("etapas")
      .values({
        ...valores,
        workspace_id: ctx.workspaceId,
        funil_id: d.funilId,
        posicao: Number(ultima.max) + 1,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return ok({ id: nova.id });
  });
}

const ordem = z.object({ funilId: uuid, etapaIds: z.array(uuid).min(1).max(50) });

/** Grava a ordem das etapas como veio da tela. A lista tem de ter exatamente as etapas do funil. */
export function reordenarEtapas(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "etapas.reordenar", async (trx) => {
    const v = analisar(ordem, entrada);
    if (!v.ok) return v.resultado;
    const atuais = await trx
      .selectFrom("etapas")
      .select("id")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("funil_id", "=", v.data.funilId)
      .execute();
    const conjunto = new Set(atuais.map((e) => e.id));
    if (conjunto.size !== v.data.etapaIds.length || !v.data.etapaIds.every((id) => conjunto.has(id))) {
      return falha("dados_invalidos", ["etapaIds"]);
    }
    for (const [i, id] of v.data.etapaIds.entries()) {
      await trx
        .updateTable("etapas")
        .set({ posicao: i + 1 })
        .where("workspace_id", "=", ctx.workspaceId)
        .where("id", "=", id)
        .execute();
    }
    return ok(null);
  });
}

const exclusaoEtapa = z.object({ id: uuid, moverPara: uuidOpcional });

/** Exclui a etapa. Se tiver negócios, eles vão para `moverPara` (outra etapa do mesmo funil). */
export function excluirEtapa(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "etapas.excluir", async (trx) => {
    const v = analisar(exclusaoEtapa, entrada);
    if (!v.ok) return v.resultado;
    const etapa = await trx
      .selectFrom("etapas")
      .select(["id", "funil_id"])
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.id)
      .executeTakeFirst();
    if (!etapa) return falha("nao_encontrado");
    const irmas = await trx
      .selectFrom("etapas")
      .select("id")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("funil_id", "=", etapa.funil_id)
      .execute();
    if (irmas.length <= 1) return falha("ultima_etapa");
    const temNegocio = await trx
      .selectFrom("negocios")
      .select("id")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("etapa_id", "=", etapa.id)
      .limit(1)
      .executeTakeFirst();
    if (temNegocio) {
      const destino = v.data.moverPara;
      if (!destino || destino === etapa.id || !irmas.some((e) => e.id === destino))
        return falha("etapa_com_negocios");
      await trx
        .updateTable("negocios")
        .set({ etapa_id: destino })
        .where("workspace_id", "=", ctx.workspaceId)
        .where("etapa_id", "=", etapa.id)
        .execute();
    }
    await trx
      .deleteFrom("etapas")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", etapa.id)
      .execute();
    return ok(null);
  });
}
