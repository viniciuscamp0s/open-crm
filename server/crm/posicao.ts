import "server-only";
import { sql } from "kysely";
import { posicaoEntre } from "@/lib/kanban";
import type { Trx } from "@/server/db/contexto";

// Onde o cartão entra na coluna. A tela mostra só os primeiros de cada etapa, então quem chega sem lugar pedido
// (lead novo, movido pela API ou por automação, reaberto) entra no topo, à vista.

function abertosDaColuna(trx: Trx, workspaceId: string, etapaId: string) {
  return trx
    .selectFrom("negocios")
    .select(["id", "posicao"])
    .where("workspace_id", "=", workspaceId)
    .where("etapa_id", "=", etapaId)
    .where("status", "=", "aberto");
}

export async function topoDaColuna(trx: Trx, workspaceId: string, etapaId: string): Promise<number> {
  const primeiro = await abertosDaColuna(trx, workspaceId, etapaId)
    .orderBy("posicao")
    .limit(1)
    .executeTakeFirst();
  return posicaoEntre(null, primeiro?.posicao ?? null);
}

/** Importação: a planilha entra depois do que já existe e mantém a ordem dela. */
export async function fimDaColuna(trx: Trx, workspaceId: string, etapaId: string): Promise<number> {
  const ultimo = await abertosDaColuna(trx, workspaceId, etapaId)
    .orderBy("posicao", "desc")
    .limit(1)
    .executeTakeFirst();
  return posicaoEntre(ultimo?.posicao ?? null, null);
}

export type Vizinhos = { acima: number | null; abaixo: number | null };

/** Entre quem o cartão `id` fica: logo abaixo de `depoisDe`, na posição `indice` ou, sem os dois, no topo. */
export async function acharVizinhos(
  trx: Trx,
  workspaceId: string,
  id: string,
  etapaId: string,
  lugar: { indice?: number; depoisDe?: string | null },
): Promise<Vizinhos> {
  const coluna = abertosDaColuna(trx, workspaceId, etapaId).where("id", "!=", id);
  const emOrdem = coluna.orderBy("posicao").orderBy("id");
  if (lugar.depoisDe) {
    const acima = await coluna.where("id", "=", lugar.depoisDe).executeTakeFirst();
    if (acima) {
      const abaixo = await emOrdem
        .where(sql<boolean>`(posicao, id) > (${acima.posicao}::double precision, ${acima.id}::uuid)`)
        .limit(1)
        .executeTakeFirst();
      return { acima: acima.posicao, abaixo: abaixo?.posicao ?? null };
    }
    // O cartão de cima saiu da coluna enquanto a pessoa arrastava: vai para o topo, sem erro.
  } else if (lugar.depoisDe === undefined && lugar.indice) {
    const [acima, abaixo] = await emOrdem
      .offset(lugar.indice - 1)
      .limit(2)
      .execute();
    if (acima) return { acima: acima.posicao, abaixo: abaixo?.posicao ?? null };
    const ultimo = await coluna.orderBy("posicao", "desc").limit(1).executeTakeFirst();
    return { acima: ultimo?.posicao ?? null, abaixo: null };
  }
  return { acima: null, abaixo: (await emOrdem.limit(1).executeTakeFirst())?.posicao ?? null };
}
