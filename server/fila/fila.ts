import "server-only";
import { sql } from "kysely";
import { esperaDaTentativa } from "@/lib/fila";
import { sistema, type Trx } from "@/server/db/contexto";
import { log } from "@/server/log";

// Fila de tarefas agendadas no banco. Quem cria registra um tipo (registrarTipo) e enfileira (enfileirar);
// o relógio interno ou o cron externo chamam processarFila. A reserva usa FOR UPDATE SKIP LOCKED e dura
// RESERVA_MS: se a instância cair no meio, a tarefa volta para a fila sozinha quando a reserva vence.
//
// Regra de quem escreve um tipo: o executor tem de ser seguro para repetir (pode rodar de novo depois de
// uma queda). Envio para fora (WhatsApp, webhook) guarda a marca do envio antes de considerar feito.

export const RESERVA_MS = 2 * 60_000;
export const LOTE = 20;

export type TarefaDaFila = {
  id: number;
  workspaceId: string | null;
  tipo: string;
  dados: Record<string, unknown>;
  tentativas: number;
};
export type Executor = (tarefa: TarefaDaFila) => Promise<void>;

/** Erro que não adianta repetir (dado apagado, configuração ausente): a tarefa desiste na hora. */
export class ErroDefinitivo extends Error {
  override name = "ErroDefinitivo";
}

type GlobalComFila = typeof globalThis & { __openCrmTipos?: Map<string, Executor> };
function tipos(): Map<string, Executor> {
  const g = globalThis as GlobalComFila;
  g.__openCrmTipos ??= new Map();
  return g.__openCrmTipos;
}

export function registrarTipo(tipo: string, executor: Executor): void {
  tipos().set(tipo, executor);
}

/**
 * Põe uma tarefa na fila. Dentro de comEspaco, passe a transação (trx): a tarefa só existe se o dado que a
 * criou existir (se a transação desfaz, ela some junto) e fica presa ao espaço da transação.
 */
export async function enfileirar(t: {
  tipo: string;
  workspaceId?: string | null;
  dados?: Record<string, unknown>;
  executarEm?: Date;
  chaveUnica?: string;
  maxTentativas?: number;
}, trx?: Trx): Promise<number | null> {
  const consulta = (trx ?? sistema())
    .insertInto("fila_tarefas")
    .values({
      tipo: t.tipo,
      workspace_id: t.workspaceId ?? null,
      dados: JSON.stringify(t.dados ?? {}),
      executar_em: t.executarEm ?? new Date(),
      chave_unica: t.chaveUnica ?? null,
      max_tentativas: t.maxTentativas ?? 5,
    })
    .onConflict((oc) => oc.column("chave_unica").doNothing());
  // Dentro de comEspaco o papel do app só insere (não lê a fila): sem returning.
  if (trx) {
    await consulta.execute();
    return null;
  }
  const linha = await consulta.returning("id").executeTakeFirst();
  return linha?.id ?? null;
}

async function reservar(agora: Date, lote: number): Promise<TarefaDaFila[]> {
  const ate = new Date(agora.getTime() + RESERVA_MS);
  const r = await sql<{
    id: number;
    workspace_id: string | null;
    tipo: string;
    dados: Record<string, unknown>;
    tentativas: number;
  }>`
    update fila_tarefas set reservado_ate = ${ate}, tentativas = tentativas + 1
    where id in (
      select id from fila_tarefas
      where status = 'pendente' and executar_em <= ${agora}
        and (reservado_ate is null or reservado_ate < ${agora})
      order by executar_em
      limit ${lote}
      for update skip locked
    )
    returning id, workspace_id, tipo, dados, tentativas
  `.execute(sistema());
  return r.rows.map((l) => ({
    id: Number(l.id),
    workspaceId: l.workspace_id,
    tipo: l.tipo,
    dados: l.dados,
    tentativas: l.tentativas,
  }));
}

export type ResumoRodada = { feitas: number; reagendadas: number; desistidas: number };

export async function processarFila(agora: Date = new Date(), lote: number = LOTE): Promise<ResumoRodada> {
  const resumo: ResumoRodada = { feitas: 0, reagendadas: 0, desistidas: 0 };
  const db = sistema();
  for (const tarefa of await reservar(agora, lote)) {
    const executor = tipos().get(tarefa.tipo);
    try {
      if (!executor) throw new ErroDefinitivo(`tipo_sem_executor: ${tarefa.tipo}`);
      await executor(tarefa);
      await db
        .updateTable("fila_tarefas")
        .set({ status: "ok", concluido_em: new Date(), reservado_ate: null, ultimo_erro: null })
        .where("id", "=", tarefa.id)
        .execute();
      resumo.feitas++;
    } catch (erro) {
      const mensagem = (erro instanceof Error ? erro.message : String(erro)).slice(0, 500);
      const max = await db
        .selectFrom("fila_tarefas")
        .select("max_tentativas")
        .where("id", "=", tarefa.id)
        .executeTakeFirst();
      const desiste = erro instanceof ErroDefinitivo || tarefa.tentativas >= (max?.max_tentativas ?? 5);
      await db
        .updateTable("fila_tarefas")
        .set(
          desiste
            ? { status: "desistido", ultimo_erro: mensagem, reservado_ate: null, concluido_em: new Date() }
            : {
                ultimo_erro: mensagem,
                reservado_ate: null,
                executar_em: new Date(agora.getTime() + esperaDaTentativa(tarefa.tentativas)),
              },
        )
        .where("id", "=", tarefa.id)
        .execute();
      log.aviso("fila", desiste ? "tarefa_desistida" : "tarefa_reagendada", {
        id: tarefa.id,
        tipo: tarefa.tipo,
        tentativas: tarefa.tentativas,
        motivo: mensagem,
      });
      if (desiste) resumo.desistidas++;
      else resumo.reagendadas++;
    }
  }
  return resumo;
}

/** Para o health deep: quantas esperam e há quanto tempo a mais velha está atrasada. */
export async function situacaoDaFila(
  agora: Date = new Date(),
): Promise<{ pendentes: number; atrasoMaximoS: number }> {
  const r = await sql<{ pendentes: number; mais_velha: Date | null }>`
    select count(*)::int as pendentes, min(executar_em) as mais_velha
    from fila_tarefas where status = 'pendente' and executar_em <= ${agora}
  `.execute(sistema());
  const linha = r.rows[0];
  const maisVelha = linha?.mais_velha ? new Date(linha.mais_velha).getTime() : agora.getTime();
  return {
    pendentes: Number(linha?.pendentes ?? 0),
    atrasoMaximoS: Math.max(0, Math.round((agora.getTime() - maisVelha) / 1000)),
  };
}
