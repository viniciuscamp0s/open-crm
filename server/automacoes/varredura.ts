import "server-only";
import { sql } from "kysely";
import { DIAS_PARADO_PADRAO } from "@/lib/painel";
import { sistema } from "@/server/db/contexto";
import { TIPO_DISTRIBUIR } from "@/server/eventos/emitir";
import { enfileirar } from "@/server/fila/fila";

// Varredura de hora em hora (tarefa "manutencao.varrer", agendada pelo relógio e pelo cron externo):
// 1. negócio parado: um evento negocio.parado por negócio, por etapa em que parou e por N dias. A chave do
//    evento impede repetir: o mesmo negócio parado na mesma etapa dispara uma vez; se mudar de etapa e
//    parar de novo, dispara de novo.
//    - origem "automacao": para cada N dias de automação ligada;
//    - origem "prazo_da_etapa": o prazo da etapa (ou 14 dias), só quando algum webhook quer o evento.
// 2. limpeza: eventos de 30 dias (os de varredura ficam 400 dias, porque a chave deles impede repetir),
//    entregas de webhook e execuções de automação antigas, e tarefas da fila terminadas há 7 dias.

export const TIPO_VARRER = "manutencao.varrer";
const LOTE = 500;

export async function agendarVarredura(agora: Date = new Date()): Promise<void> {
  const hora = agora.toISOString().slice(0, 13);
  await enfileirar({ tipo: TIPO_VARRER, chaveUnica: `varrer:${hora}`, maxTentativas: 2 });
}

type Parado = { workspace_id: string; id: string; contato_id: string | null; etapa_id: string; etapa_desde: Date };

async function emitirParados(linhas: Parado[], dias: number, origem: "automacao" | "prazo_da_etapa"): Promise<number> {
  let n = 0;
  for (const l of linhas) {
    const desde = new Date(l.etapa_desde);
    const ev = await sistema()
      .insertInto("eventos")
      .values({
        workspace_id: l.workspace_id,
        tipo: "negocio.parado",
        negocio_id: l.id,
        contato_id: l.contato_id,
        dados: JSON.stringify({ dias, origem, etapa_id: l.etapa_id, etapa_desde: desde.toISOString() }),
        chave: `parado:${origem === "automacao" ? `a${dias}` : "e"}:${l.id}:${desde.getTime()}`,
      })
      .onConflict((oc) => oc.columns(["workspace_id", "chave"]).where("chave", "is not", null).doNothing())
      .returning("id")
      .executeTakeFirst();
    if (!ev) continue;
    await enfileirar({ tipo: TIPO_DISTRIBUIR, workspaceId: l.workspace_id, dados: { eventoId: ev.id } });
    n++;
  }
  return n;
}

export async function varrer(agora: Date = new Date()): Promise<{ parados: number }> {
  const db = sistema();
  let parados = 0;

  const grupos = await db
    .selectFrom("automacoes")
    .select(["workspace_id", "dias_parado"])
    .where("ativo", "=", true)
    .where("gatilho", "=", "negocio.parado")
    .where("dias_parado", "is not", null)
    .groupBy(["workspace_id", "dias_parado"])
    .execute();
  for (const g of grupos) {
    const dias = Number(g.dias_parado);
    const linhas = await db
      .selectFrom("negocios")
      .select(["workspace_id", "id", "contato_id", "etapa_id", "etapa_desde"])
      .where("workspace_id", "=", g.workspace_id)
      .where("status", "=", "aberto")
      .where("etapa_desde", "<", new Date(agora.getTime() - dias * 86_400_000))
      .orderBy("etapa_desde")
      .limit(LOTE)
      .execute();
    parados += await emitirParados(linhas, dias, "automacao");
  }

  const comWebhook = await db
    .selectFrom("webhooks_saida")
    .select("workspace_id")
    .distinct()
    .where("ativo", "=", true)
    .where(sql<boolean>`'negocio.parado' = any (eventos)`)
    .execute();
  for (const w of comWebhook) {
    const linhas = await sql<Parado & { prazo: number }>`
      select n.workspace_id, n.id, n.contato_id, n.etapa_id, n.etapa_desde,
             coalesce(e.prazo_dias, ${DIAS_PARADO_PADRAO})::int as prazo
      from negocios n
      join etapas e on e.workspace_id = n.workspace_id and e.id = n.etapa_id
      where n.workspace_id = ${w.workspace_id} and n.status = 'aberto'
        and n.etapa_desde < ${agora}::timestamptz - make_interval(days => coalesce(e.prazo_dias, ${DIAS_PARADO_PADRAO}))
      order by n.etapa_desde
      limit ${LOTE}
    `.execute(db);
    for (const l of linhas.rows) parados += await emitirParados([l], l.prazo, "prazo_da_etapa");
  }

  const dia = 86_400_000;
  await db
    .deleteFrom("eventos")
    .where((eb) =>
      eb.or([
        eb.and([eb("chave", "is", null), eb("criado_em", "<", new Date(agora.getTime() - 30 * dia))]),
        eb("criado_em", "<", new Date(agora.getTime() - 400 * dia)),
      ]),
    )
    .execute();
  await db.deleteFrom("webhook_entregas").where("criado_em", "<", new Date(agora.getTime() - 30 * dia)).execute();
  await db.deleteFrom("automacao_execucoes").where("criado_em", "<", new Date(agora.getTime() - 90 * dia)).execute();
  await db
    .deleteFrom("fila_tarefas")
    .where("status", "in", ["ok", "desistido"])
    .where("concluido_em", "<", new Date(agora.getTime() - 7 * dia))
    .execute();
  return { parados };
}
