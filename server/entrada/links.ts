import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { textoObrigatorio, textoOpcional, uuid, uuidOpcional } from "@/server/crm/esquemas";
import type { LinkEntrada } from "@/server/db/tipos";

// Cadastro dos links de entrada de lead (Configurações > Integrações). Só dono e admin.

export function listarLinks(ctx: Ctx): Promise<Resultado<LinkEntrada[]>> {
  return rodar(ctx, "configurar", "entrada.listar", async (trx) =>
    ok(await trx.selectFrom("links_entrada").selectAll().where("workspace_id", "=", ctx.workspaceId).orderBy("criado_em").execute()),
  );
}

const dadosLink = z.object({
  nome: textoObrigatorio(80),
  origem: textoOpcional(100),
  etapaId: uuidOpcional,
  urlObrigado: z
    .union([z.string().trim().url().max(2000).refine((u) => /^https?:\/\//.test(u)), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
});

export function criarLink(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string; token: string }>> {
  return rodar(ctx, "configurar", "entrada.criar", async (trx) => {
    const v = analisar(dadosLink, entrada);
    if (!v.ok) return v.resultado;
    let funilId: string | null = null;
    if (v.data.etapaId) {
      const e = await trx
        .selectFrom("etapas")
        .select("funil_id")
        .where("workspace_id", "=", ctx.workspaceId)
        .where("id", "=", v.data.etapaId)
        .executeTakeFirst();
      if (!e) return falha("nao_encontrado", ["etapaId"]);
      funilId = e.funil_id;
    }
    const token = randomBytes(24).toString("base64url");
    const novo = await trx
      .insertInto("links_entrada")
      .values({
        workspace_id: ctx.workspaceId,
        nome: v.data.nome,
        token,
        origem: v.data.origem,
        funil_id: funilId,
        etapa_id: funilId ? v.data.etapaId : null,
        url_obrigado: v.data.urlObrigado,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return ok({ id: novo.id, token });
  });
}

export function ligarLink(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "entrada.ligar", async (trx) => {
    const v = analisar(z.object({ id: uuid, ativo: z.boolean() }), entrada);
    if (!v.ok) return v.resultado;
    const r = await trx
      .updateTable("links_entrada")
      .set({ ativo: v.data.ativo })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.id)
      .executeTakeFirst();
    return Number(r.numUpdatedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}

export function excluirLink(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "entrada.excluir", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return v.resultado;
    const r = await trx
      .deleteFrom("links_entrada")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    return Number(r.numDeletedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}
