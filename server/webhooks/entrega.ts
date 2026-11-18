import "server-only";
import { decifrar } from "@/server/cifra";
import { sistema } from "@/server/db/contexto";
import { type EventoGuardado, retratar } from "@/server/eventos/contexto";
import { enfileirar, ErroDefinitivo, type TarefaDaFila } from "@/server/fila/fila";
import { log } from "@/server/log";
import { assinar, CABECALHO_ASSINATURA } from "./assinatura";
import { postarSeguro } from "./rede";

// Entrega de evento a webhook (docs/api.md). O corpo é montado uma vez e guardado: toda reentrega manda
// exatamente o mesmo, com a mesma identificação (quem recebe usa X-OpenCRM-Entrega para ignorar repetição).
// Reentrega pela fila: 1, 5, 15, 30, 60 min e depois de 2 em 2 h, até MAX_TENTATIVAS. Endereço bloqueado
// pelo anti-SSRF não se repete. FALHAS_PARA_DESLIGAR entregas perdidas seguidas desligam o webhook.

export const TIPO_ENTREGAR = "webhook.entregar";
export const MAX_TENTATIVAS = 8;
export const FALHAS_PARA_DESLIGAR = 20;

export async function criarEntrega(workspaceId: string, webhookId: string, ev: EventoGuardado): Promise<string | null> {
  const retrato = await retratar(ev);
  const corpo = {
    id: ev.id,
    evento: ev.tipo,
    criado_em: ev.criado_em.toISOString(),
    espaco_id: workspaceId,
    dados: { ...ev.dados, contato: retrato.contato, negocio: retrato.negocio },
  };
  const nova = await sistema()
    .insertInto("webhook_entregas")
    .values({
      workspace_id: workspaceId,
      webhook_id: webhookId,
      evento_id: ev.id,
      evento_tipo: ev.tipo,
      corpo: JSON.stringify(corpo),
    })
    .onConflict((oc) => oc.columns(["workspace_id", "webhook_id", "evento_id"]).doNothing())
    .returning("id")
    .executeTakeFirst();
  if (!nova) return null;
  await agendarEntrega(workspaceId, nova.id, 0);
  return nova.id;
}

export async function agendarEntrega(workspaceId: string, entregaId: string, rodada: number): Promise<void> {
  await enfileirar({
    tipo: TIPO_ENTREGAR,
    workspaceId,
    dados: { entregaId },
    chaveUnica: `wh:${entregaId}:${rodada}`,
    maxTentativas: MAX_TENTATIVAS,
  });
}

export async function entregar(t: TarefaDaFila, agora: Date = new Date()): Promise<void> {
  const workspaceId = t.workspaceId;
  const entregaId = t.dados.entregaId;
  if (!workspaceId || typeof entregaId !== "string") throw new ErroDefinitivo("entrega_sem_dados");
  const db = sistema();
  const e = await db
    .selectFrom("webhook_entregas as e")
    .innerJoin("webhooks_saida as w", (j) =>
      j.onRef("w.id", "=", "e.webhook_id").onRef("w.workspace_id", "=", "e.workspace_id"),
    )
    .select(["e.id", "e.status", "e.corpo", "e.tentativas", "e.evento_tipo", "w.id as webhook_id", "w.url", "w.ativo", "w.segredo_cifrado"])
    .where("e.workspace_id", "=", workspaceId)
    .where("e.id", "=", entregaId)
    .executeTakeFirst();
  if (!e || e.status === "entregue") return;
  if (!e.ativo) {
    await db.updateTable("webhook_entregas").set({ status: "falhou", ultimo_erro: "webhook_desligado" }).where("id", "=", e.id).execute();
    return;
  }
  const corpo = JSON.stringify(e.corpo);
  const r = await postarSeguro(e.url, corpo, {
    "content-type": "application/json",
    "user-agent": "OPEN-CRM-Webhook/1",
    "x-opencrm-evento": e.evento_tipo,
    "x-opencrm-entrega": e.id,
    [CABECALHO_ASSINATURA]: assinar(decifrar(e.segredo_cifrado), corpo, Math.floor(agora.getTime() / 1000)),
  });
  if (r.ok) {
    await db
      .updateTable("webhook_entregas")
      .set({ status: "entregue", entregue_em: agora, ultimo_http: r.status, ultimo_erro: null, tentativas: e.tentativas + 1 })
      .where("id", "=", e.id)
      .execute();
    await db.updateTable("webhooks_saida").set({ falhas_seguidas: 0 }).where("id", "=", e.webhook_id).execute();
    return;
  }
  const definitivo = r.erro === "endereco_bloqueado" || r.erro === "endereco_interno" || r.erro.startsWith("use_");
  const ultima = definitivo || t.tentativas >= MAX_TENTATIVAS;
  await db
    .updateTable("webhook_entregas")
    .set({
      tentativas: e.tentativas + 1,
      ultimo_http: r.status,
      ultimo_erro: r.erro.slice(0, 500),
      ...(ultima ? { status: "falhou" as const } : {}),
    })
    .where("id", "=", e.id)
    .execute();
  if (!ultima) throw new Error(`webhook_falhou: ${r.erro}`);
  const w = await db
    .updateTable("webhooks_saida")
    .set((eb) => ({ falhas_seguidas: eb("falhas_seguidas", "+", 1) }))
    .where("id", "=", e.webhook_id)
    .returning("falhas_seguidas")
    .executeTakeFirst();
  if ((w?.falhas_seguidas ?? 0) >= FALHAS_PARA_DESLIGAR) {
    await db
      .updateTable("webhooks_saida")
      .set({ ativo: false, desativado_motivo: `${FALHAS_PARA_DESLIGAR} entregas seguidas sem sucesso` })
      .where("id", "=", e.webhook_id)
      .execute();
    log.aviso("webhooks", "webhook_desligado", { workspaceId, webhookId: e.webhook_id });
  }
  throw new ErroDefinitivo(`webhook_desistiu: ${r.erro}`);
}
