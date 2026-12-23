import "server-only";
import { z } from "zod";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { uuid } from "@/server/crm/esquemas";
import { registrarEvento } from "@/server/crm/linha-do-tempo";
import { pararFollowUp, reiniciarFollowUp } from "@/server/follow-up/estado";
import { despachar, prepararSaida } from "./envio";

// O que a equipe faz numa conversa: enviar e os controles de atendimento (assumir, devolver ao SDR, pausar o
// SDR). A leitura (lista, conversa aberta) mora em ./caixa.

export * from "./caixa";

const pedidoEnvio = z.object({ conversaId: uuid, texto: z.string().max(4000) });

/**
 * A equipe envia pela tela. Com o SDR ligado, quem escreve assume a conversa (o SDR para de falar nela);
 * com o SDR desligado, a mensagem recomeça o follow-up como qualquer mensagem nossa.
 */
export async function enviarComoEquipe(
  ctx: Ctx,
  entrada: unknown,
  agora: Date = new Date(),
): Promise<Resultado<{ mensagemId: string; enviada: boolean }>> {
  const preparo = await rodar(ctx, "trabalhar", "conversas.enviar", async (trx) => {
    const v = analisar(pedidoEnvio, entrada);
    if (!v.ok) return v.resultado;
    const texto = v.data.texto.trim();
    if (!texto) return falha("mensagem_vazia", ["texto"]);
    const conversa = await trx
      .selectFrom("conversas")
      .select(["humano_desde", "saiu_em"])
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.conversaId)
      .executeTakeFirst();
    if (!conversa) return falha("nao_encontrado");
    const canal = await trx
      .selectFrom("canais_whatsapp")
      .select("estado")
      .where("workspace_id", "=", ctx.workspaceId)
      .executeTakeFirst();
    if (canal?.estado !== "conectado") return falha("whatsapp_desconectado");
    const sdr = await trx
      .selectFrom("sdr_config")
      .select("ligado")
      .where("workspace_id", "=", ctx.workspaceId)
      .executeTakeFirst();
    const mensagemId = await prepararSaida(
      trx,
      ctx.workspaceId,
      v.data.conversaId,
      texto,
      "humano",
      agora,
      ctx.userId,
    );
    if (sdr?.ligado && !conversa.humano_desde) {
      await trx
        .updateTable("conversas")
        .set({ humano_desde: agora })
        .where("workspace_id", "=", ctx.workspaceId)
        .where("id", "=", v.data.conversaId)
        .execute();
      await pararFollowUp(trx, ctx.workspaceId, v.data.conversaId, "humano");
    } else if (!conversa.humano_desde && !conversa.saiu_em) {
      await reiniciarFollowUp(trx, ctx.workspaceId, v.data.conversaId, agora);
    }
    return ok({ mensagemId });
  });
  if (!preparo.ok) return preparo;
  const envio = await despachar(ctx.workspaceId, preparo.data.mensagemId);
  return ok({ mensagemId: preparo.data.mensagemId, enviada: envio.ok });
}

const pedidoControle = z.object({
  conversaId: uuid,
  acao: z.enum(["assumir", "devolver", "pausar", "retomar"]),
});

export function controlarConversa(
  ctx: Ctx,
  entrada: unknown,
  agora: Date = new Date(),
): Promise<Resultado<null>> {
  return rodar(ctx, "trabalhar", "conversas.controlar", async (trx) => {
    const v = analisar(pedidoControle, entrada);
    if (!v.ok) return v.resultado;
    const { conversaId, acao } = v.data;
    const mudanca =
      acao === "assumir"
        ? { humano_desde: agora }
        : acao === "devolver"
          ? { humano_desde: null }
          : { sdr_pausado: acao === "pausar" };
    const r = await trx
      .updateTable("conversas")
      .set(mudanca)
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", conversaId)
      .returning("contato_id")
      .executeTakeFirst();
    if (!r) return falha("nao_encontrado");
    if (acao === "assumir") await pararFollowUp(trx, ctx.workspaceId, conversaId, "humano");
    if (acao === "assumir" || acao === "devolver") {
      await registrarEvento(trx, ctx.workspaceId, ctx.userId, {
        tipo: acao === "assumir" ? "humano_assumiu" : "devolvida_ao_sdr",
        texto: acao === "assumir" ? "Atendimento humano assumiu a conversa" : "Conversa devolvida ao SDR",
        contatoId: r.contato_id,
      });
    }
    return ok(null);
  });
}
