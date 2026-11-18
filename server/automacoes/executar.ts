import "server-only";
import { z } from "zod";
import { condicoesPassam, decidirTrava, esquemaAcao, esquemaCondicao } from "@/lib/automacoes/regras";
import type { StatusExecucao } from "@/server/db/tipos";
import { sistema } from "@/server/db/contexto";
import { rodarNaCadeia } from "@/server/eventos/cadeia";
import { lerEvento, retratar } from "@/server/eventos/contexto";
import { log } from "@/server/log";
import { executarAcao } from "./acoes";

// Roda uma automação para um evento (tarefa "automacao.executar", criada pela distribuição).
// No máximo uma vez por evento: a linha de execução é gravada ANTES das ações (chave única automação +
// evento); se o processo cair no meio, a repetição acha a linha e não refaz nada. A trava contra laço
// (lib/automacoes/regras.ts) decide antes de qualquer ação, e o motivo fica na execução, visível na tela.

const condicoes = z.array(esquemaCondicao);
const acoes = z.array(esquemaAcao);

export type Desfecho = StatusExecucao | "sem_automacao" | "sem_evento" | "condicao_falsa" | "ja_rodou";

export async function executarAutomacao(
  workspaceId: string,
  automacaoId: string,
  eventoId: string,
  agora: Date = new Date(),
): Promise<Desfecho> {
  const db = sistema();
  const a = await db
    .selectFrom("automacoes")
    .selectAll()
    .where("workspace_id", "=", workspaceId)
    .where("id", "=", automacaoId)
    .executeTakeFirst();
  if (!a?.ativo) return "sem_automacao";
  const ev = await lerEvento(workspaceId, eventoId);
  if (!ev) return "sem_evento";

  const conds = condicoes.safeParse(a.condicoes);
  const lista = acoes.safeParse(a.acoes);
  const retrato = await retratar(ev);
  if (conds.success && !condicoesPassam(conds.data, retrato.fatos)) return "condicao_falsa";

  const alvoId = retrato.negocio?.id ?? retrato.contato?.id ?? null;
  let q = db
    .selectFrom("automacao_execucoes")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .where("workspace_id", "=", workspaceId)
    .where("automacao_id", "=", automacaoId)
    .where("status", "in", ["rodando", "ok", "parcial", "falhou"])
    .where("criado_em", ">", new Date(agora.getTime() - 3_600_000));
  q = alvoId ? q.where("alvo_id", "=", alvoId) : q.where("alvo_id", "is", null);
  const recentes = Number((await q.executeTakeFirst())?.n ?? 0);
  const trava = decidirTrava({ automacaoId, cadeia: ev.cadeia, execucoesNaUltimaHora: recentes });
  const invalida = !conds.success || !lista.success;

  const status: StatusExecucao = invalida ? "falhou" : trava.pode ? "rodando" : "bloqueada";
  const detalhe = invalida ? "configuração inválida: abra e salve a automação de novo" : trava.pode ? null : trava.motivo;
  const execucao = await db
    .insertInto("automacao_execucoes")
    .values({ workspace_id: workspaceId, automacao_id: automacaoId, evento_id: eventoId, alvo_id: alvoId, status, detalhe })
    .onConflict((oc) => oc.columns(["workspace_id", "automacao_id", "evento_id"]).doNothing())
    .returning("id")
    .executeTakeFirst();
  if (!execucao) return "ja_rodou";
  if (status !== "rodando" || !lista.success) {
    log.aviso("automacoes", status === "bloqueada" ? "laco_bloqueado" : "automacao_invalida", {
      workspaceId,
      automacaoId,
      eventoId,
      motivo: detalhe,
    });
    return status;
  }

  const resultados = await rodarNaCadeia([...ev.cadeia, automacaoId], async () => {
    const saida: { ok: boolean; detalhe: string }[] = [];
    for (const [indice, acao] of lista.data.entries()) {
      try {
        saida.push(await executarAcao(acao, { workspaceId, ev, retrato, execucaoId: execucao.id, indice, agora }));
      } catch (erro) {
        log.erro("automacoes", "acao_falhou", erro, { workspaceId, automacaoId, eventoId, acao: acao.tipo });
        saida.push({ ok: false, detalhe: `${acao.tipo}: falha inesperada (veja o log)` });
      }
    }
    return saida;
  });
  const certos = resultados.filter((r) => r.ok).length;
  const final: StatusExecucao = certos === resultados.length ? "ok" : certos > 0 ? "parcial" : "falhou";
  await db
    .updateTable("automacao_execucoes")
    .set({ status: final, detalhe: resultados.map((r) => r.detalhe).join(" | ").slice(0, 1000) })
    .where("id", "=", execucao.id)
    .execute();
  await db
    .updateTable("automacoes")
    .set((eb) => ({ execucoes: eb("execucoes", "+", 1), ultima_execucao_em: agora }))
    .where("workspace_id", "=", workspaceId)
    .where("id", "=", automacaoId)
    .execute();
  return final;
}
