import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { excluirAutomacao, ligarAutomacao, listarAutomacoes, salvarAutomacao } from "@/server/automacoes/config";
import { executarAutomacao } from "@/server/automacoes/executar";
import { varrer } from "@/server/automacoes/varredura";
import { enviarWhatsappDeAutomacao } from "@/server/automacoes/whatsapp";
import type { Ctx } from "@/server/crm/base";
import { salvarContato } from "@/server/crm/contatos";
import { semearFunilPadrao } from "@/server/crm/funis";
import { moverNegocio, salvarNegocio } from "@/server/crm/negocios";
import { processarFila } from "@/server/fila/fila";
import { registrarTarefasAgendadas } from "@/server/tarefas-agendadas";
import { registrarMensagem } from "@/server/whatsapp/entrada";
import { definirWhatsappParaTestes } from "@/server/whatsapp/evolution";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";
import { criarEspaco } from "../apoio/dados";
import { criarCanal, whatsappFalso } from "../apoio/whatsapp";

let banco: BancoDeTeste;
let ctx: Ctx;
let etapas: { id: string; nome: string }[];

function dado<T>(r: { ok: true; data: T } | { ok: false; error: { code: string } }): T {
  if (!r.ok) throw new Error(`esperava ok, veio ${r.error.code}`);
  return r.data;
}

/** Roda a fila até esvaziar o que está vencido (com teto, para um laço aparecer como falha e não travar). */
async function esvaziarFila(rodadas = 15): Promise<number> {
  let total = 0;
  for (let i = 0; i < rodadas; i++) {
    const r = await processarFila(new Date(Date.now() + 1000), 50);
    const n = r.feitas + r.reagendadas + r.desistidas;
    total += n;
    if (n === 0) return total;
  }
  throw new Error("a fila não esvaziou: laço?");
}

async function criarLigada(dados: Record<string, unknown>): Promise<string> {
  const { id } = dado(await salvarAutomacao(ctx, dados));
  dado(await ligarAutomacao(ctx, { id, ativo: true }));
  return id;
}

async function execucoes(automacaoId: string) {
  return banco.db.selectFrom("automacao_execucoes").selectAll().where("automacao_id", "=", automacaoId).execute();
}

beforeEach(async () => {
  banco = await novoBanco();
  registrarTarefasAgendadas();
  const e = await criarEspaco(banco.db, "Loja");
  await banco.db.transaction().execute((trx) => semearFunilPadrao(trx, e.workspaceId));
  ctx = { workspaceId: e.workspaceId, userId: e.userId, papel: "dono" };
  etapas = await banco.db
    .selectFrom("etapas")
    .select(["id", "nome"])
    .where("workspace_id", "=", e.workspaceId)
    .orderBy("posicao")
    .execute();
});
afterEach(async () => banco.fechar());

describe("automações por evento", () => {
  it("nasce desligada e, desligada, não grava evento nem age", async () => {
    const { id } = dado(
      await salvarAutomacao(ctx, { nome: "Boas-vindas", gatilho: "contato.criado", acoes: [{ tipo: "etiquetar", etiqueta: "novo" }] }),
    );
    const lista = dado(await listarAutomacoes(ctx));
    expect(lista.automacoes.find((a) => a.id === id)?.ativo).toBe(false);
    dado(await salvarContato(ctx, { nome: "Ana" }));
    expect(await banco.db.selectFrom("eventos").selectAll().execute()).toHaveLength(0);
  });

  it("membro não configura automação", async () => {
    const r = await salvarAutomacao({ ...ctx, papel: "membro" }, { nome: "x", gatilho: "contato.criado", acoes: [{ tipo: "etiquetar", etiqueta: "a" }] });
    expect(r.ok ? "ok" : r.error.code).toBe("sem_permissao");
  });

  it("recusa ação que aponta para etapa de outro espaço", async () => {
    const outro = await criarEspaco(banco.db, "Outro");
    await banco.db.transaction().execute((trx) => semearFunilPadrao(trx, outro.workspaceId));
    const etapaAlheia = await banco.db.selectFrom("etapas").select("id").where("workspace_id", "=", outro.workspaceId).executeTakeFirstOrThrow();
    const r = await salvarAutomacao(ctx, { nome: "x", gatilho: "negocio.criado", acoes: [{ tipo: "mover_etapa", etapaId: etapaAlheia.id }] });
    expect(r.ok ? "ok" : r.error.code).toBe("automacao_invalida");
  });

  it("etapa mudou + condição → cria tarefa; noutra etapa não age", async () => {
    const alvo = etapas[2];
    if (!alvo || !etapas[1]) throw new Error("funil padrão sem etapas");
    const id = await criarLigada({
      nome: "Proposta pede tarefa",
      gatilho: "negocio.etapa_mudou",
      condicoes: [{ campo: "etapa", operador: "igual", valor: alvo.id }],
      acoes: [{ tipo: "criar_tarefa", titulo: "Ligar para o cliente", prazoDias: 1, responsavel: "ninguem" }],
    });
    const n = dado(await salvarNegocio(ctx, { titulo: "Venda", valor: "1000" }));
    dado(await moverNegocio(ctx, { id: n.id, etapaId: etapas[1].id }));
    await esvaziarFila();
    expect(await banco.db.selectFrom("tarefas").selectAll().execute()).toHaveLength(0);
    dado(await moverNegocio(ctx, { id: n.id, etapaId: alvo.id }));
    await esvaziarFila();
    const tarefas = await banco.db.selectFrom("tarefas").selectAll().execute();
    expect(tarefas.map((t) => [t.titulo, t.negocio_id])).toEqual([["Ligar para o cliente", n.id]]);
    expect((await execucoes(id)).map((e) => e.status)).toEqual(["ok"]);
  });

  it("trava contra laço: duas automações que se devolvem param sozinhas", async () => {
    const [e1, e2] = [etapas[1], etapas[2]];
    if (!e1 || !e2) throw new Error("funil padrão sem etapas");
    const a = await criarLigada({
      nome: "A",
      gatilho: "negocio.etapa_mudou",
      condicoes: [{ campo: "etapa", operador: "igual", valor: e2.id }],
      acoes: [{ tipo: "mover_etapa", etapaId: e1.id }],
    });
    const b = await criarLigada({
      nome: "B",
      gatilho: "negocio.etapa_mudou",
      condicoes: [{ campo: "etapa", operador: "igual", valor: e1.id }],
      acoes: [{ tipo: "mover_etapa", etapaId: e2.id }],
    });
    const n = dado(await salvarNegocio(ctx, { titulo: "Venda" }));
    dado(await moverNegocio(ctx, { id: n.id, etapaId: e2.id }));
    await esvaziarFila();
    const todas = [...(await execucoes(a)), ...(await execucoes(b))];
    expect(todas.some((e) => e.status === "bloqueada" && /laco/.test(e.detalhe ?? ""))).toBe(true);
    expect(todas.map((e) => e.status).sort()).toEqual(["bloqueada", "ok", "ok"]);
  });

  it("etiqueta posta por uma automação dispara a de etiqueta (cadeia), e mensagem recebida é gatilho", async () => {
    await criarCanal(banco.db, ctx.workspaceId);
    const primeira = await criarLigada({
      nome: "Pediu preço",
      gatilho: "mensagem.recebida",
      condicoes: [{ campo: "texto", operador: "contem", valor: "preço" }],
      acoes: [{ tipo: "etiquetar", etiqueta: "quente" }],
    });
    const segunda = await criarLigada({
      nome: "Quente vira tarefa",
      gatilho: "contato.etiquetado",
      condicoes: [{ campo: "etiqueta", operador: "igual", valor: "quente" }],
      acoes: [{ tipo: "criar_tarefa", titulo: "Responder lead quente", prazoDias: 0, responsavel: "ninguem" }],
    });
    await registrarMensagem(ctx.workspaceId, {
      idExterno: "M1",
      deMim: false,
      jid: "5511977776666@s.whatsapp.net",
      telefone: "5511977776666",
      nome: "Bia",
      tipo: "texto",
      texto: "Qual o preço?",
    });
    await esvaziarFila();
    const contato = await banco.db.selectFrom("contatos").select("etiquetas").where("telefone", "=", "5511977776666").executeTakeFirstOrThrow();
    expect(contato.etiquetas).toEqual(["quente"]);
    expect((await execucoes(primeira))[0]?.status).toBe("ok");
    expect((await execucoes(segunda))[0]?.status).toBe("ok");
    const ev = await banco.db.selectFrom("eventos").select(["tipo", "cadeia"]).where("tipo", "=", "contato.etiquetado").executeTakeFirstOrThrow();
    expect(ev.cadeia).toEqual([primeira]);
  });

  it("WhatsApp por automação espera a janela (domingo vai para segunda 08h) e troca {nome}", async () => {
    const wa = whatsappFalso();
    definirWhatsappParaTestes(wa);
    await criarCanal(banco.db, ctx.workspaceId);
    const id = await criarLigada({
      nome: "Boas-vindas",
      gatilho: "contato.criado",
      acoes: [{ tipo: "enviar_whatsapp", texto: "Oi, {nome}! Recebemos seu contato." }],
    });
    dado(await salvarContato(ctx, { nome: "Carla Dias", telefone: "(11) 96666-5555" }));
    await processarFila(new Date(Date.now() + 1000)); // só distribui
    const tarefa = await banco.db
      .selectFrom("fila_tarefas")
      .select(["dados"])
      .where("tipo", "=", "automacao.executar")
      .executeTakeFirstOrThrow();
    const domingo = new Date("2026-11-22T15:00:00-03:00");
    expect(await executarAutomacao(ctx.workspaceId, id, String(tarefa.dados.eventoId), domingo)).toBe("ok");
    const envio = await banco.db
      .selectFrom("fila_tarefas")
      .select(["id", "workspace_id", "tipo", "dados", "tentativas", "executar_em"])
      .where("tipo", "=", "automacao.whatsapp")
      .executeTakeFirstOrThrow();
    expect(new Date(envio.executar_em).toISOString()).toBe(new Date("2026-11-23T08:00:00-03:00").toISOString());
    await enviarWhatsappDeAutomacao(
      { id: Number(envio.id), workspaceId: envio.workspace_id, tipo: envio.tipo, dados: envio.dados, tentativas: 1 },
      new Date("2026-11-23T09:00:00-03:00"),
    );
    expect(wa.enviadas).toEqual([{ instancia: "oc-teste01", jid: "5511966665555@s.whatsapp.net", texto: "Oi, Carla! Recebemos seu contato." }]);
    const m = await banco.db.selectFrom("mensagens").select(["autor", "status"]).executeTakeFirstOrThrow();
    expect(m).toEqual({ autor: "automacao", status: "enviada" });
  });

  it("negócio parado há N dias dispara uma vez por etapa; excluir para tudo", async () => {
    const id = await criarLigada({
      nome: "Parado 3 dias",
      gatilho: "negocio.parado",
      diasParado: 3,
      acoes: [{ tipo: "criar_tarefa", titulo: "Retomar negócio parado", prazoDias: 0, responsavel: "do_negocio" }],
    });
    const n = dado(await salvarNegocio(ctx, { titulo: "Parado", responsavelId: ctx.userId }));
    const agora = new Date();
    await sql`update negocios set etapa_desde = ${new Date(agora.getTime() - 4 * 86_400_000)} where id = ${n.id}`.execute(banco.db);
    expect((await varrer(agora)).parados).toBe(1);
    await esvaziarFila();
    expect((await varrer(agora)).parados).toBe(0);
    await esvaziarFila();
    const tarefas = await banco.db.selectFrom("tarefas").select(["titulo", "responsavel_id"]).execute();
    expect(tarefas).toEqual([{ titulo: "Retomar negócio parado", responsavel_id: ctx.userId }]);
    dado(await excluirAutomacao(ctx, id));
    expect(await execucoes(id)).toHaveLength(0);
  });
});
