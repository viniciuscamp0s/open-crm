import "server-only";
import { sql } from "kysely";
import { sistema } from "@/server/db/contexto";
import { enfileirar } from "@/server/fila/fila";
import { criarEntrega } from "@/server/webhooks/entrega";
import { lerEvento } from "./contexto";

// Distribui um evento: uma tarefa por automação que quer o tipo (a automação roda separada, então a falha
// de uma não repete as outras) e uma entrega por webhook inscrito. Seguro para repetir: as chaves únicas
// da fila e da entrega impedem duplicar.
//
// negocio.parado tem duas origens (server/automacoes/varredura.ts): "automacao" (o N dias de cada automação,
// só para automações com o mesmo N) e "prazo_da_etapa" (o prazo da etapa, só para webhooks).

export const TIPO_EXECUTAR = "automacao.executar";

export async function distribuirEvento(workspaceId: string, eventoId: string): Promise<void> {
  const ev = await lerEvento(workspaceId, eventoId);
  if (!ev) return;
  const parado = ev.tipo === "negocio.parado";
  const origem = ev.dados.origem;

  if (!parado || origem === "automacao") {
    let q = sistema()
      .selectFrom("automacoes")
      .select("id")
      .where("workspace_id", "=", workspaceId)
      .where("ativo", "=", true)
      .where("gatilho", "=", ev.tipo);
    if (parado) q = q.where("dias_parado", "=", Number(ev.dados.dias));
    for (const a of await q.execute()) {
      await enfileirar({
        tipo: TIPO_EXECUTAR,
        workspaceId,
        dados: { automacaoId: a.id, eventoId },
        chaveUnica: `auto:${a.id}:${eventoId}`,
        maxTentativas: 3,
      });
    }
  }

  if (!parado || origem === "prazo_da_etapa") {
    const ganchos = await sistema()
      .selectFrom("webhooks_saida")
      .select("id")
      .where("workspace_id", "=", workspaceId)
      .where("ativo", "=", true)
      .where(sql<boolean>`${ev.tipo} = any (eventos)`)
      .execute();
    for (const g of ganchos) await criarEntrega(workspaceId, g.id, ev);
  }
}
