import "server-only";
import { TIPO_WHATSAPP_AUTOMACAO } from "@/server/automacoes/acoes";
import { executarAutomacao } from "@/server/automacoes/executar";
import { agendarVarredura, TIPO_VARRER, varrer } from "@/server/automacoes/varredura";
import { enviarWhatsappDeAutomacao } from "@/server/automacoes/whatsapp";
import { distribuirEvento, TIPO_EXECUTAR } from "@/server/eventos/distribuir";
import { TIPO_DISTRIBUIR } from "@/server/eventos/emitir";
import { ErroDefinitivo, registrarTipo } from "@/server/fila/fila";
import { TIPO_TOQUE } from "@/server/follow-up/estado";
import { executarToque } from "@/server/follow-up/motor";
import { processarCadastro } from "@/server/meta/processar";
import { TIPO_META_CADASTRO } from "@/server/meta/receber";
import { responder } from "@/server/sdr/motor";
import { executarSilencioDoPrazo, TIPO_PRAZO } from "@/server/sdr/prazo";
import { entregar, TIPO_ENTREGAR } from "@/server/webhooks/entrega";
import { TIPO_SDR } from "@/server/whatsapp/entrada";

// Registro único dos tipos de tarefa da fila. O boot chama uma vez; a rota do cron externo chama também
// (registrar de novo só substitui o mesmo executor). Tipo novo entra aqui.
export function registrarTarefasAgendadas(): void {
  registrarTipo(TIPO_SDR, async (t) => {
    const mensagemId = t.dados.mensagemId;
    if (!t.workspaceId || typeof mensagemId !== "string") throw new ErroDefinitivo("sdr_sem_dados");
    await responder(t.workspaceId, mensagemId);
  });
  registrarTipo(TIPO_PRAZO, async (t) => {
    if (!t.workspaceId) throw new ErroDefinitivo("prazo_sem_espaco");
    await executarSilencioDoPrazo(t.workspaceId, t.dados);
  });
  registrarTipo(TIPO_TOQUE, async (t) => {
    if (!t.workspaceId) throw new ErroDefinitivo("toque_sem_espaco");
    await executarToque(t.workspaceId, t.dados);
  });
  registrarTipo(TIPO_META_CADASTRO, async (t) => {
    const cadastroId = t.dados.cadastroId;
    if (!t.workspaceId || typeof cadastroId !== "string") throw new ErroDefinitivo("meta_sem_dados");
    await processarCadastro(t.workspaceId, cadastroId);
  });
  registrarTipo(TIPO_DISTRIBUIR, async (t) => {
    const eventoId = t.dados.eventoId;
    if (!t.workspaceId || typeof eventoId !== "string") throw new ErroDefinitivo("evento_sem_dados");
    await distribuirEvento(t.workspaceId, eventoId);
  });
  registrarTipo(TIPO_EXECUTAR, async (t) => {
    const { automacaoId, eventoId } = t.dados;
    if (!t.workspaceId || typeof automacaoId !== "string" || typeof eventoId !== "string")
      throw new ErroDefinitivo("automacao_sem_dados");
    await executarAutomacao(t.workspaceId, automacaoId, eventoId);
  });
  registrarTipo(TIPO_WHATSAPP_AUTOMACAO, (t) => enviarWhatsappDeAutomacao(t));
  registrarTipo(TIPO_ENTREGAR, (t) => entregar(t));
  registrarTipo(TIPO_VARRER, async () => {
    await varrer();
  });
}

/** Tarefas que se repetem sozinhas (a varredura de hora em hora). Chamado a cada rodada do relógio e do cron. */
export async function agendarRecorrentes(agora: Date = new Date()): Promise<void> {
  await agendarVarredura(agora);
}
