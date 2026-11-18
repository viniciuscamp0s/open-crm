import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PapelNoEspaco } from "@/lib/papeis";
import type { Ctx } from "@/server/crm/base";
import {
  criarCampo,
  definirObrigatorioNaEtapa,
  listarCampos,
  salvarValoresDeCampos,
} from "@/server/crm/campos";
import { adicionarNota, listarContatos, obterContato, salvarContato } from "@/server/crm/contatos";
import { listarEmpresas, obterEmpresa, salvarEmpresa } from "@/server/crm/empresas";
import { excluirEtapa, listarFunis, salvarEtapa, salvarFunil, semearFunilPadrao } from "@/server/crm/funis";
import { fecharNegocio, moverNegocio, obterNegocio, salvarNegocio } from "@/server/crm/negocios";
import { carregarPainel } from "@/server/crm/painel";
import { carregarQuadro } from "@/server/crm/quadro";
import { concluirTarefa, listarAgenda, salvarTarefa } from "@/server/crm/tarefas";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";
import { adicionarMembro, criarEspaco } from "../apoio/dados";

let banco: BancoDeTeste;
let ctx: Ctx;

function como(papel: PapelNoEspaco, userId = ctx.userId): Ctx {
  return { ...ctx, papel, userId };
}

function dado<T>(r: { ok: true; data: T } | { ok: false; error: { code: string } }): T {
  if (!r.ok) throw new Error(`esperava ok, veio ${r.error.code}`);
  return r.data;
}

beforeEach(async () => {
  banco = await novoBanco();
  const e = await criarEspaco(banco.db, "Loja");
  await banco.db.transaction().execute((trx) => semearFunilPadrao(trx, e.workspaceId));
  ctx = { workspaceId: e.workspaceId, userId: e.userId, papel: "dono" };
});
afterEach(async () => banco.fechar());

describe("contatos e empresas", () => {
  it("cria, impede telefone repetido e busca por nome sem acento, telefone e e-mail", async () => {
    const empresa = dado(await salvarEmpresa(ctx, { nome: "Padaria Pão Quente" }));
    const ana = dado(
      await salvarContato(ctx, {
        nome: "Ana Lúcia",
        telefone: "(11) 98888-7777",
        email: "ANA@exemplo.com",
        empresaId: empresa.id,
      }),
    );
    await salvarContato(ctx, { nome: "Bruno", telefone: "21 3333-4444" });

    const repetido = await salvarContato(ctx, { nome: "Outra", telefone: "+55 11 98888-7777" });
    expect(repetido).toMatchObject({ ok: false, error: { code: "telefone_em_uso" } });
    expect(await salvarContato(ctx, { nome: "X", telefone: "123" })).toMatchObject({
      ok: false,
      error: { code: "telefone_invalido" },
    });

    const porNome = dado(await listarContatos(ctx, { termo: "lucia" }));
    expect(porNome.itens.map((c) => c.nome)).toEqual(["Ana Lúcia"]);
    expect(porNome.itens[0]?.empresa_nome).toBe("Padaria Pão Quente");
    expect(dado(await listarContatos(ctx, { termo: "8888-7777" })).itens.map((c) => c.id)).toEqual([ana.id]);
    expect(dado(await listarContatos(ctx, { termo: "ana@exem" })).itens).toHaveLength(1);
    expect(dado(await listarContatos(ctx, { termo: "%" })).itens).toHaveLength(0);

    const detalheEmpresa = dado(await obterEmpresa(ctx, empresa.id));
    expect(detalheEmpresa.contatos.map((c) => c.nome)).toEqual(["Ana Lúcia"]);
    expect(dado(await listarEmpresas(ctx, { termo: "pao" })).itens[0]?.contatos).toBe(1);
  });

  it("linha do tempo registra criação e nota", async () => {
    const c = dado(await salvarContato(ctx, { nome: "Carla" }));
    dado(await adicionarNota(ctx, { texto: "Ligou pedindo orçamento", contatoId: c.id }));
    const detalhe = dado(await obterContato(ctx, c.id));
    expect(detalhe.eventos.map((e) => e.tipo)).toEqual(["nota", "contato_criado"]);
    expect(detalhe.eventos[0]?.autor_nome).toBeTruthy();
  });

  it("id de outro espaço não é encontrado", async () => {
    const outro = await criarEspaco(banco.db, "Vizinho");
    const ctxOutro: Ctx = { workspaceId: outro.workspaceId, userId: outro.userId, papel: "dono" };
    const c = dado(await salvarContato(ctx, { nome: "Sigilo" }));
    expect(await obterContato(ctxOutro, c.id)).toMatchObject({
      ok: false,
      error: { code: "nao_encontrado" },
    });
    expect(await salvarContato(ctxOutro, { id: c.id, nome: "Invadido" })).toMatchObject({
      ok: false,
      error: { code: "nao_encontrado" },
    });
  });
});

describe("negócios, funil e kanban", () => {
  it("cria no funil padrão, move entre etapas na posição pedida e registra na linha do tempo", async () => {
    const funil = dado(await listarFunis(ctx))[0]!;
    const [e1, e2] = funil.etapas;
    const a = dado(await salvarNegocio(ctx, { titulo: "A", valor: "1.000,00" }));
    const b = dado(await salvarNegocio(ctx, { titulo: "B", valor: "500" }));
    const c = dado(await salvarNegocio(ctx, { titulo: "C" }));
    dado(await moverNegocio(ctx, { id: a.id, etapaId: e2!.id }));
    dado(await moverNegocio(ctx, { id: c.id, etapaId: e2!.id, indice: 0 }));
    dado(await moverNegocio(ctx, { id: b.id, etapaId: e1!.id, indice: 0 }));

    const quadro = dado(await carregarQuadro(ctx, null));
    expect(quadro.colunas[0]?.cartoes.map((x) => x.titulo)).toEqual(["B"]);
    expect(quadro.colunas[1]?.cartoes.map((x) => x.titulo)).toEqual(["C", "A"]);
    expect(quadro.colunas[1]?.somaCentavos).toBe(100000);
    const detalhe = dado(await obterNegocio(ctx, a.id));
    expect(detalhe.eventos.map((e) => e.tipo)).toEqual(["etapa_mudou", "negocio_criado"]);
    expect(detalhe.negocio.valor_centavos).toBe(100000);
  });

  it("campo obrigatório na etapa barra a entrada até ser preenchido", async () => {
    const funil = dado(await listarFunis(ctx))[0]!;
    const proposta = funil.etapas[2]!;
    const campo = dado(
      await criarCampo(ctx, { entidade: "negocio", rotulo: "Valor da proposta", tipo: "moeda" }),
    );
    dado(
      await definirObrigatorioNaEtapa(ctx, { campoId: campo.id, etapaId: proposta.id, obrigatorio: true }),
    );
    const n = dado(await salvarNegocio(ctx, { titulo: "Reforma" }));

    const barrado = await moverNegocio(ctx, { id: n.id, etapaId: proposta.id });
    expect(barrado).toMatchObject({
      ok: false,
      error: { code: "campos_obrigatorios", campos: ["Valor da proposta"] },
    });
    dado(
      await salvarValoresDeCampos(ctx, {
        entidade: "negocio",
        id: n.id,
        valores: { valor_da_proposta: "2.500,00" },
      }),
    );
    dado(await moverNegocio(ctx, { id: n.id, etapaId: proposta.id }));
    const campos = dado(await listarCampos(ctx, "negocio"));
    expect(campos[0]?.chave).toBe("valor_da_proposta");
  });

  it("perder exige motivo, ganhar fecha, negócio fechado não se move, reabrir volta", async () => {
    const funil = dado(await listarFunis(ctx))[0]!;
    const n = dado(await salvarNegocio(ctx, { titulo: "Contrato" }));
    expect(await fecharNegocio(ctx, { id: n.id, resultado: "perdido" })).toMatchObject({
      ok: false,
      error: { code: "motivo_obrigatorio" },
    });
    dado(await fecharNegocio(ctx, { id: n.id, resultado: "ganho" }));
    expect(await moverNegocio(ctx, { id: n.id, etapaId: funil.etapas[1]!.id })).toMatchObject({
      ok: false,
      error: { code: "negocio_fechado" },
    });
    dado(await fecharNegocio(ctx, { id: n.id, resultado: "aberto" }));
    dado(await fecharNegocio(ctx, { id: n.id, resultado: "perdido", motivo: "Preço" }));
    const d = dado(await obterNegocio(ctx, n.id));
    expect(d.negocio).toMatchObject({ status: "perdido", motivo_perda: "Preço" });
    expect(d.eventos.map((e) => e.tipo)).toEqual([
      "negocio_perdido",
      "negocio_reaberto",
      "negocio_ganho",
      "negocio_criado",
    ]);
  });

  it("etapas editáveis: cria, edita, e excluir etapa com negócios exige destino", async () => {
    const f = dado(await salvarFunil(ctx, { nome: "Pós-venda" }));
    const nova = dado(
      await salvarEtapa(ctx, {
        funilId: f.id,
        nome: "Onboarding",
        cor: "#AA00FF",
        prazoDias: "5",
        probabilidade: "40",
      }),
    );
    const funis = dado(await listarFunis(ctx));
    const posVenda = funis.find((x) => x.id === f.id)!;
    expect(posVenda.etapas.map((e) => e.nome)).toEqual(["Entrada", "Onboarding"]);
    expect(posVenda.etapas[1]).toMatchObject({ cor: "#aa00ff", prazo_dias: 5, probabilidade: 40 });
    const n = dado(await salvarNegocio(ctx, { titulo: "Cliente novo", etapaId: nova.id }));
    expect(await excluirEtapa(ctx, { id: nova.id })).toMatchObject({
      ok: false,
      error: { code: "etapa_com_negocios" },
    });
    dado(await excluirEtapa(ctx, { id: nova.id, moverPara: posVenda.etapas[0]!.id }));
    expect(dado(await obterNegocio(ctx, n.id)).etapa.nome).toBe("Entrada");
    expect(await excluirEtapa(ctx, { id: posVenda.etapas[0]!.id })).toMatchObject({
      ok: false,
      error: { code: "ultima_etapa" },
    });
  });

  it("membro trabalha mas não configura", async () => {
    const membro = await adicionarMembro(banco.db, ctx.workspaceId, "membro");
    const ctxMembro = como("membro", membro);
    expect((await salvarNegocio(ctxMembro, { titulo: "Pode", responsavelId: membro })).ok).toBe(true);
    expect(await criarCampo(ctxMembro, { entidade: "contato", rotulo: "X", tipo: "texto" })).toMatchObject({
      ok: false,
      error: { code: "sem_permissao" },
    });
    expect(await salvarFunil(ctxMembro, { nome: "Não pode" })).toMatchObject({
      ok: false,
      error: { code: "sem_permissao" },
    });
  });

  it("responsável precisa ser membro do espaço", async () => {
    const r = await salvarNegocio(ctx, { titulo: "X", responsavelId: "alguem-de-fora" });
    expect(r).toMatchObject({ ok: false, error: { code: "nao_encontrado" } });
  });
});

describe("tarefas e painel", () => {
  it("agenda em baldes, filtro minhas e conclusão", async () => {
    const agora = new Date("2026-11-18T13:00:00Z");
    const c = dado(await salvarContato(ctx, { nome: "Dora" }));
    const outro = await adicionarMembro(banco.db, ctx.workspaceId);
    dado(
      await salvarTarefa(ctx, {
        titulo: "Ligar",
        venceEm: "2026-11-18T08:00",
        contatoId: c.id,
        responsavelId: ctx.userId,
      }),
    );
    dado(
      await salvarTarefa(ctx, {
        titulo: "Enviar proposta",
        venceEm: "2026-11-18T18:00",
        responsavelId: ctx.userId,
      }),
    );
    const t3 = dado(
      await salvarTarefa(ctx, { titulo: "Visitar", venceEm: "2026-11-25T10:00", responsavelId: outro }),
    );
    dado(await salvarTarefa(ctx, { titulo: "Sem data" }));

    const agenda = dado(await listarAgenda(ctx, {}, agora));
    expect(agenda.atrasadas.map((t) => t.titulo)).toEqual(["Ligar"]);
    expect(agenda.hoje.map((t) => t.titulo)).toEqual(["Enviar proposta"]);
    expect(agenda.proximas.map((t) => t.titulo)).toEqual(["Visitar"]);
    expect(agenda.sem_prazo.map((t) => t.titulo)).toEqual(["Sem data"]);
    expect(dado(await listarAgenda(ctx, { minhas: true }, agora)).proximas).toHaveLength(0);

    dado(await concluirTarefa(ctx, { id: t3.id, concluida: true }));
    expect(dado(await listarAgenda(ctx, {}, agora)).proximas).toHaveLength(0);
    expect(dado(await obterContato(ctx, c.id)).eventos.map((e) => e.tipo)).toContain("tarefa_criada");
  });

  it("painel: abertos, valor, ponderado, conversão, ticket e previstos", async () => {
    const funil = dado(await listarFunis(ctx))[0]!;
    const hoje = new Date();
    const daqui10 = new Date(hoje.getTime() + 10 * 86_400_000).toISOString().slice(0, 10);
    await salvarNegocio(ctx, { titulo: "Aberto 1", valor: "1000", previsaoFechamento: daqui10 });
    const a2 = dado(await salvarNegocio(ctx, { titulo: "Aberto 2", valor: "3000" }));
    dado(await moverNegocio(ctx, { id: a2.id, etapaId: funil.etapas[2]!.id })); // 50%
    const g = dado(await salvarNegocio(ctx, { titulo: "Ganho", valor: "2000" }));
    dado(await fecharNegocio(ctx, { id: g.id, resultado: "ganho" }));
    const p = dado(await salvarNegocio(ctx, { titulo: "Perdido", valor: "9000" }));
    dado(await fecharNegocio(ctx, { id: p.id, resultado: "perdido", motivo: "Sumiu" }));

    const painel = dado(await carregarPainel(ctx, { periodo: 30 }));
    expect(painel.numeros).toMatchObject({
      abertos: 2,
      valorAbertoCentavos: 400000,
      valorPonderadoCentavos: 100000 * 0.1 + 300000 * 0.5,
      ganhosNoPeriodo: 1,
      perdidosNoPeriodo: 1,
      conversaoPercentual: 50,
      ticketMedioCentavos: 200000,
      previstosQuantidade: 1,
      previstosValorCentavos: 100000,
      parados: 0,
    });
    expect(painel.etapas.map((e) => e.quantidade)).toEqual([1, 0, 1, 0, 0]);
  });
});
