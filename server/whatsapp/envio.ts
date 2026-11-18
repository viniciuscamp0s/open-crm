import "server-only";
import type { AutorMensagem } from "@/server/db/tipos";
import { comEspaco, type Trx } from "@/server/db/contexto";
import { log } from "@/server/log";
import { EvolutionErro, whatsapp } from "./evolution";

// Envio de mensagem, em duas partes (docs/canais.md):
// 1. prepararSaida, dentro da transação de quem decidiu enviar: grava a mensagem como "pendente". A marca
//    fica no banco antes de qualquer coisa sair, então uma tarefa repetida depois de uma queda não envia
//    duas vezes (quem chama confere o próprio estado antes).
// 2. despachar, fora de transação: chama a Evolution e marca "enviada" (com o id do WhatsApp) ou "falhou".

export async function prepararSaida(
  trx: Trx,
  workspaceId: string,
  conversaId: string,
  texto: string,
  autor: Exclude<AutorMensagem, "contato">,
  agora: Date,
  autorId: string | null = null,
): Promise<string> {
  const m = await trx
    .insertInto("mensagens")
    .values({
      workspace_id: workspaceId,
      conversa_id: conversaId,
      direcao: "saida",
      autor,
      autor_id: autorId,
      texto: texto.slice(0, 8000),
      status: "pendente",
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await trx
    .updateTable("conversas")
    .set({ ultima_mensagem_em: agora, ultima_previa: texto.replace(/\s+/g, " ").slice(0, 200) })
    .where("workspace_id", "=", workspaceId)
    .where("id", "=", conversaId)
    .execute();
  return m.id;
}

export type Despacho = { ok: true; idExterno: string } | { ok: false; motivo: string };

export async function despachar(workspaceId: string, mensagemId: string): Promise<Despacho> {
  const ctx = { workspaceId, userId: null };
  const alvo = await comEspaco(ctx, (trx) =>
    trx
      .selectFrom("mensagens as m")
      .innerJoin("conversas as v", (j) => j.onRef("v.id", "=", "m.conversa_id").onRef("v.workspace_id", "=", "m.workspace_id"))
      .innerJoin("canais_whatsapp as c", "c.workspace_id", "m.workspace_id")
      .select(["m.texto", "m.status", "v.jid", "c.instancia", "c.estado"])
      .where("m.workspace_id", "=", workspaceId)
      .where("m.id", "=", mensagemId)
      .executeTakeFirst(),
  );
  if (!alvo || alvo.status !== "pendente" || !alvo.texto) return { ok: false, motivo: "nada_a_enviar" };

  let resultado: Despacho;
  if (alvo.estado !== "conectado") {
    resultado = { ok: false, motivo: "whatsapp_desconectado" };
  } else {
    try {
      const { idExterno } = await whatsapp().enviarTexto(alvo.instancia, alvo.jid, alvo.texto);
      resultado = { ok: true, idExterno };
    } catch (erro) {
      resultado = { ok: false, motivo: erro instanceof EvolutionErro ? erro.message : "falha_inesperada" };
    }
  }
  await comEspaco(ctx, async (trx) => {
    if (resultado.ok) {
      // O eco do webhook pode ter chegado antes e já gravado o id (nesta ou noutra linha): aí só o status.
      const dono = await trx
        .selectFrom("mensagens")
        .select("id")
        .where("workspace_id", "=", workspaceId)
        .where("id_externo", "=", resultado.idExterno)
        .executeTakeFirst();
      await trx
        .updateTable("mensagens")
        .set(dono ? { status: "enviada", erro: null } : { status: "enviada", erro: null, id_externo: resultado.idExterno })
        .where("workspace_id", "=", workspaceId)
        .where("id", "=", mensagemId)
        .execute();
    } else {
      await trx
        .updateTable("mensagens")
        .set({ status: "falhou", erro: resultado.motivo.slice(0, 500) })
        .where("workspace_id", "=", workspaceId)
        .where("id", "=", mensagemId)
        .execute();
    }
  });
  if (!resultado.ok) log.aviso("whatsapp", "envio_falhou", { workspaceId, mensagemId, motivo: resultado.motivo });
  return resultado;
}
