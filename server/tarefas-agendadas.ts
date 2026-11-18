import "server-only";
import { ErroDefinitivo, registrarTipo } from "@/server/fila/fila";
import { TIPO_TOQUE } from "@/server/follow-up/estado";
import { executarToque } from "@/server/follow-up/motor";
import { responder } from "@/server/sdr/motor";
import { TIPO_SDR } from "@/server/whatsapp/entrada";

// Registro único dos tipos de tarefa da fila. O boot chama uma vez; a rota do cron externo chama também
// (registrar de novo só substitui o mesmo executor). Tipo novo entra aqui.
export function registrarTarefasAgendadas(): void {
  registrarTipo(TIPO_SDR, async (t) => {
    const mensagemId = t.dados.mensagemId;
    if (!t.workspaceId || typeof mensagemId !== "string") throw new ErroDefinitivo("sdr_sem_dados");
    await responder(t.workspaceId, mensagemId);
  });
  registrarTipo(TIPO_TOQUE, async (t) => {
    if (!t.workspaceId) throw new ErroDefinitivo("toque_sem_espaco");
    await executarToque(t.workspaceId, t.dados);
  });
}
