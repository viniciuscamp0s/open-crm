import "server-only";
import { sql } from "kysely";
import { EVENTO_DA_LINHA_DO_TEMPO, type TipoEventoPublico } from "@/lib/automacoes/eventos";
import type { Trx } from "@/server/db/contexto";
import { enfileirar } from "@/server/fila/fila";
import { cadeiaAtual } from "./cadeia";

// Emissão de evento de negócio (caixa de saída). Roda dentro da transação de quem fez a mudança: se ela
// desfaz, o evento some junto. Só grava quando alguma automação ligada ou webhook ativo quer o tipo, então
// quem não usa automação nem webhook não paga nada além de uma consulta pequena.

export const TIPO_DISTRIBUIR = "evento.distribuir";

export type NovoEventoPublico = {
  tipo: TipoEventoPublico;
  contatoId?: string | null;
  negocioId?: string | null;
  dados?: Record<string, unknown>;
};

export async function alguemQuer(trx: Trx, workspaceId: string, tipo: TipoEventoPublico): Promise<boolean> {
  const r = await sql<{ quer: boolean }>`
    select exists (
      select 1 from automacoes where workspace_id = ${workspaceId} and ativo and gatilho = ${tipo}
      union all
      select 1 from webhooks_saida where workspace_id = ${workspaceId} and ativo and ${tipo} = any (eventos)
    ) as quer
  `.execute(trx);
  return r.rows[0]?.quer ?? false;
}

export async function emitirEvento(trx: Trx, workspaceId: string, e: NovoEventoPublico): Promise<void> {
  if (!(await alguemQuer(trx, workspaceId, e.tipo))) return;
  const ev = await trx
    .insertInto("eventos")
    .values({
      workspace_id: workspaceId,
      tipo: e.tipo,
      contato_id: e.contatoId ?? null,
      negocio_id: e.negocioId ?? null,
      dados: JSON.stringify(e.dados ?? {}),
      cadeia: cadeiaAtual(),
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await enfileirar({ tipo: TIPO_DISTRIBUIR, workspaceId, dados: { eventoId: ev.id } }, trx);
}

/** Chamado por registrarEvento: o tipo da linha do tempo que tem evento público vira evento. */
export async function emitirDaLinhaDoTempo(
  trx: Trx,
  workspaceId: string,
  tipoLinha: string,
  alvo: { contatoId?: string | null; negocioId?: string | null; texto?: string | null; dados?: Record<string, unknown> },
): Promise<void> {
  const tipo = EVENTO_DA_LINHA_DO_TEMPO[tipoLinha];
  if (!tipo) return;
  await emitirEvento(trx, workspaceId, {
    tipo,
    contatoId: alvo.contatoId,
    negocioId: alvo.negocioId,
    dados: { ...(alvo.dados ?? {}), ...(alvo.texto ? { texto: alvo.texto } : {}) },
  });
}
