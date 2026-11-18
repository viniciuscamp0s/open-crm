import "server-only";
import { z } from "zod";
import { EVENTOS, type TipoEventoPublico } from "@/lib/automacoes/eventos";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { conferirUrlDeWebhook } from "@/lib/webhooks/rede";
import { cifrar } from "@/server/cifra";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { textoObrigatorio, uuid } from "@/server/crm/esquemas";
import type { WebhookEntrega } from "@/server/db/tipos";
import { novoSegredoDeWebhook } from "./assinatura";
import { agendarEntrega } from "./entrega";
import { redeInternaLiberada } from "./rede";

// Cadastro dos webhooks de saída (Configurações > Integrações). Só dono e admin. O segredo de assinatura
// aparece só na criação. O endereço passa pelo anti-SSRF ao salvar e de novo a cada entrega.

export type WebhookNaTela = {
  id: string;
  nome: string;
  url: string;
  eventos: string[];
  ativo: boolean;
  falhas_seguidas: number;
  desativado_motivo: string | null;
  entregas: Pick<WebhookEntrega, "id" | "evento_tipo" | "status" | "tentativas" | "ultimo_http" | "ultimo_erro" | "criado_em">[];
};

export function listarWebhooks(ctx: Ctx): Promise<Resultado<WebhookNaTela[]>> {
  return rodar(ctx, "configurar", "webhooks.listar", async (trx) => {
    const ganchos = await trx
      .selectFrom("webhooks_saida")
      .select(["id", "nome", "url", "eventos", "ativo", "falhas_seguidas", "desativado_motivo"])
      .where("workspace_id", "=", ctx.workspaceId)
      .orderBy("criado_em")
      .execute();
    const saida: WebhookNaTela[] = [];
    for (const g of ganchos) {
      const entregas = await trx
        .selectFrom("webhook_entregas")
        .select(["id", "evento_tipo", "status", "tentativas", "ultimo_http", "ultimo_erro", "criado_em"])
        .where("workspace_id", "=", ctx.workspaceId)
        .where("webhook_id", "=", g.id)
        .orderBy("criado_em", "desc")
        .limit(10)
        .execute();
      saida.push({ ...g, entregas });
    }
    return ok(saida);
  });
}

const dadosWebhook = z.object({
  nome: textoObrigatorio(80),
  url: z.string().trim().min(10).max(2000),
  eventos: z
    .array(z.enum(EVENTOS as unknown as [TipoEventoPublico, ...TipoEventoPublico[]]))
    .min(1)
    .max(EVENTOS.length),
});

/** Cria o webhook e devolve o segredo de assinatura, que nunca mais aparece. */
export function criarWebhook(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string; segredo: string }>> {
  return rodar(ctx, "configurar", "webhooks.criar", async (trx) => {
    const v = analisar(dadosWebhook, entrada);
    if (!v.ok) return v.resultado;
    const conf = conferirUrlDeWebhook(v.data.url, redeInternaLiberada());
    if (!conf.ok) return falha("url_webhook_invalida", ["url"]);
    const segredo = novoSegredoDeWebhook();
    const novo = await trx
      .insertInto("webhooks_saida")
      .values({
        workspace_id: ctx.workspaceId,
        nome: v.data.nome,
        url: conf.url.toString(),
        eventos: [...new Set(v.data.eventos)],
        segredo_cifrado: cifrar(segredo),
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return ok({ id: novo.id, segredo });
  });
}

export function ligarWebhook(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "webhooks.ligar", async (trx) => {
    const v = analisar(z.object({ id: uuid, ativo: z.boolean() }), entrada);
    if (!v.ok) return v.resultado;
    const r = await trx
      .updateTable("webhooks_saida")
      .set(v.data.ativo ? { ativo: true, falhas_seguidas: 0, desativado_motivo: null } : { ativo: false })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.id)
      .executeTakeFirst();
    return Number(r.numUpdatedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}

export function excluirWebhook(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "webhooks.excluir", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return v.resultado;
    const r = await trx
      .deleteFrom("webhooks_saida")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    return Number(r.numDeletedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}

/** Manda de novo uma entrega (mesmo corpo, mesma identificação). */
export async function reenviarEntrega(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  const r = await rodar(ctx, "configurar", "webhooks.reenviar", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return v.resultado;
    const e = await trx
      .updateTable("webhook_entregas")
      .set({ status: "pendente" })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .returning(["id", "tentativas"])
      .executeTakeFirst();
    return e ? ok(e) : falha("nao_encontrado");
  });
  if (!r.ok) return r;
  // A fila é tabela de sistema: o agendamento sai fora da transação do espaço, com uma chave nova por rodada.
  await agendarEntrega(ctx.workspaceId, r.data.id, Date.now());
  return ok(null);
}
