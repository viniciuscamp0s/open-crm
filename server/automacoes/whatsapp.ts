import "server-only";
import { FUSO_PADRAO } from "@/lib/agenda";
import { dentroDaJanela, proximoHorarioPermitido } from "@/lib/follow-up/janela";
import { aplicarVariaveis } from "@/lib/follow-up/textos";
import { comEspaco } from "@/server/db/contexto";
import { ErroDefinitivo, enfileirar, type TarefaDaFila } from "@/server/fila/fila";
import { despachar, prepararSaida } from "@/server/whatsapp/envio";
import { TIPO_WHATSAPP_AUTOMACAO } from "./acoes";

// Envio de WhatsApp pedido por automação. Tarefa de uma tentativa só (no máximo uma vez: melhor não enviar
// do que enviar duas). Confere de novo a janela (a tarefa pode ter ficado parada) e nunca escreve para quem
// pediu para sair. Contato sem conversa e com telefone ganha a conversa pelo número.

const fuso = () => process.env.OPEN_CRM_FUSO || FUSO_PADRAO;

export async function enviarWhatsappDeAutomacao(t: TarefaDaFila, agora: Date = new Date()): Promise<void> {
  const workspaceId = t.workspaceId;
  const { contatoId, texto } = t.dados;
  if (!workspaceId || typeof contatoId !== "string" || typeof texto !== "string")
    throw new ErroDefinitivo("whatsapp_automacao_sem_dados");
  if (!dentroDaJanela(agora, fuso())) {
    await enfileirar({
      tipo: TIPO_WHATSAPP_AUTOMACAO,
      workspaceId,
      dados: t.dados,
      executarEm: proximoHorarioPermitido(agora, fuso()),
      chaveUnica: `autowa-r:${t.id}`,
      maxTentativas: 1,
    });
    return;
  }
  const mensagemId = await comEspaco({ workspaceId, userId: null }, async (trx) => {
    const contato = await trx
      .selectFrom("contatos")
      .select(["id", "nome", "telefone"])
      .where("workspace_id", "=", workspaceId)
      .where("id", "=", contatoId)
      .executeTakeFirst();
    if (!contato) return null;
    let conversa = await trx
      .selectFrom("conversas")
      .select(["id", "saiu_em"])
      .where("workspace_id", "=", workspaceId)
      .where("contato_id", "=", contato.id)
      .executeTakeFirst();
    if (!conversa) {
      if (!contato.telefone) return null;
      conversa = await trx
        .insertInto("conversas")
        .values({ workspace_id: workspaceId, contato_id: contato.id, jid: `${contato.telefone}@s.whatsapp.net` })
        .returning(["id", "saiu_em"])
        .executeTakeFirstOrThrow();
    }
    if (conversa.saiu_em) return null;
    const corpo = aplicarVariaveis(texto, { nome: contato.nome });
    return prepararSaida(trx, workspaceId, conversa.id, corpo, "automacao", agora);
  });
  if (!mensagemId) throw new ErroDefinitivo("whatsapp_automacao_sem_destino");
  const d = await despachar(workspaceId, mensagemId);
  if (!d.ok) throw new ErroDefinitivo(`whatsapp_automacao_falhou: ${d.motivo}`);
}
