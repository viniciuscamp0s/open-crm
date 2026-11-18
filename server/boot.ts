import "server-only";
import { conferirAmbiente } from "@/lib/ambiente";
import { anunciarPrimeiroAcesso } from "@/server/auth/primeiro-acesso";
import { migrarPostgres } from "@/server/db/migrar";
import { processarFila } from "@/server/fila/fila";
import { log } from "@/server/log";
import { agendarRecorrentes, registrarTarefasAgendadas } from "@/server/tarefas-agendadas";

// Sequência de subida (chamada por instrumentation.ts, uma vez por processo):
// 1. confere o ambiente de produção e recusa subir quebrado, dizendo causa e solução;
// 2. aplica as migrações pendentes (com trava, seguro com várias instâncias);
// 3. anuncia o primeiro acesso no log, se ainda não houver conta;
// 4. registra os tipos de tarefa da fila (SDR, follow-up, automações, webhooks) e liga o relógio interno
//    (a cada 30 s), que também agenda a varredura de hora em hora.

export const INTERVALO_DO_RELOGIO_MS = 30_000;

export async function subir(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    const problemas = conferirAmbiente(process.env);
    if (problemas.length) {
      for (const p of problemas)
        log.erro("boot", "ambiente_invalido", new Error(`${p.variavel}: ${p.causa}`), { solucao: p.solucao });
      process.exit(1);
    }
  }
  const url = process.env.DATABASE_URL;
  if (url && process.env.OPEN_CRM_MIGRAR_NO_BOOT !== "0") {
    try {
      const r = await migrarPostgres(url);
      log.info("boot", "migracoes_ok", { total: r.aplicadas.length });
    } catch (erro) {
      log.erro("boot", "migracao_falhou", erro, {
        solucao: "Leia a mensagem acima; a tabela de erros está em docs/erros.md",
      });
      process.exit(1);
    }
  }
  try {
    await anunciarPrimeiroAcesso();
  } catch (erro) {
    log.erro("boot", "primeiro_acesso_falhou", erro);
  }
  registrarTarefasAgendadas();
  if (process.env.OPEN_CRM_RELOGIO !== "0") ligarRelogio();
}

function ligarRelogio(): void {
  let rodando = false;
  const timer = setInterval(async () => {
    if (rodando) return; // uma rodada lenta não empilha outra
    rodando = true;
    try {
      await agendarRecorrentes();
      const r = await processarFila();
      if (r.feitas || r.reagendadas || r.desistidas) log.info("relogio", "rodada_da_fila", r);
    } catch (erro) {
      log.erro("relogio", "rodada_falhou", erro);
    } finally {
      rodando = false;
    }
  }, INTERVALO_DO_RELOGIO_MS);
  timer.unref();
}
