import "server-only";
import type { NotificacaoMeta } from "@/lib/meta/webhook";
import { comEspaco, sistema } from "@/server/db/contexto";
import { enfileirar } from "@/server/fila/fila";

export const TIPO_META_CADASTRO = "meta.cadastro";

export async function receberNotificacao(itens: NotificacaoMeta[]): Promise<void> {
  for (const item of itens) {
    const pagina = await sistema()
      .selectFrom("meta_paginas")
      .select(["id", "workspace_id"])
      .where("page_id", "=", item.pageId)
      .where("ligado", "=", true)
      .executeTakeFirst();
    if (!pagina) continue;
    await comEspaco({ workspaceId: pagina.workspace_id, userId: null }, async (trx) => {
      const cadastro = await trx
        .insertInto("meta_cadastros")
        .values({
          workspace_id: pagina.workspace_id,
          pagina_id: pagina.id,
          leadgen_id: item.leadgenId,
          form_id: item.formId,
          criado_na_meta: item.criadoEm,
        })
        .onConflict((oc) => oc.columns(["workspace_id", "leadgen_id"]).doNothing())
        .returning("id")
        .executeTakeFirst();
      if (!cadastro) return;
      await enfileirar(
        {
          tipo: TIPO_META_CADASTRO,
          workspaceId: pagina.workspace_id,
          dados: { cadastroId: cadastro.id },
          chaveUnica: `meta:${pagina.workspace_id}:${item.leadgenId}`,
          maxTentativas: 5,
        },
        trx,
      );
    });
  }
}
