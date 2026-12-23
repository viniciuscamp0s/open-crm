import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FILTROS_VAZIOS, type FiltrosDoQuadro } from "@/lib/quadro/filtros";
import type { Ctx } from "@/server/crm/base";
import { definirEtiquetas, obterContato, opcoesDeContato } from "@/server/crm/contatos";
import { listarFunis } from "@/server/crm/funis";
import { fecharNegocio, moverNegocio, salvarNegocio } from "@/server/crm/negocios";
import { carregarMaisCartoes, carregarQuadro } from "@/server/crm/quadro";
import { carregarSaude } from "@/server/crm/saude";
import { comEspaco } from "@/server/db/contexto";
import { versaoDoEspaco } from "@/server/versao";
import {
  abrirConversa,
  listarConversas,
  mensagensAnteriores,
  sincronizarConversa,
} from "@/server/whatsapp/conversas";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";
import { criarLead, dado, espacoComFunil } from "../apoio/leads";

let banco: BancoDeTeste;
let ctx: Ctx & { userId: string };
let vizinho: Ctx & { userId: string };
let etapas: { id: string }[];
let funilId: string;

const filtro = (f: Partial<FiltrosDoQuadro>): FiltrosDoQuadro => ({ ...FILTROS_VAZIOS, ...f });
async function noQuadro(f: Partial<FiltrosDoQuadro>, quem: Ctx = ctx): Promise<string[]> {
  const q = dado(await carregarQuadro(quem, null, { filtros: filtro(f) }));
  const nomes = q.colunas.flatMap((c) => c.cartoes.map((x) => x.contato_nome ?? x.titulo));
  expect(
    q.colunas.reduce((s, c) => s + c.total, 0),
    "o total acompanha o filtro",
  ).toBe(nomes.length);
  return nomes.sort();
}
const naCaixa = async (busca: string, quem: Ctx = ctx) =>
  dado(await listarConversas(quem, { busca }))
    .itens.map((i) => i.nome)
    .sort();

beforeAll(async () => {
  banco = await novoBanco();
  ctx = await espacoComFunil(banco);
  vizinho = await espacoComFunil(banco, "Vizinho");
  const funil = dado(await listarFunis(ctx))[0]!;
  funilId = funil.id;
  etapas = funil.etapas;
  await criarLead(banco, ctx, {
    nome: "João da Conceição",
    telefone: "11988884321",
    etiquetas: ["quente", "vip"],
    origem: "site",
    valor: "100",
    responsavelId: ctx.userId,
    conversa: {
      jid: "5511988884321@s.whatsapp.net",
      mensagens: [
        ["nos", "Olá"],
        ["contato", "Quero um orçamento de pérgola"],
      ],
      naoLidas: 1,
    },
  });
  await criarLead(banco, ctx, {
    nome: "Ana 100%",
    etiquetas: ["quente"],
    origem: "indicacao",
    valor: "50",
    etapaId: etapas[1]!.id,
    // Só a conversa tem o número, no formato antigo, sem o 9.
    conversa: {
      jid: "552177776666@s.whatsapp.net",
      mensagens: [
        ["contato", "Oi"],
        ["nos", "Bom dia"],
      ],
    },
  });
  await criarLead(banco, ctx, {
    nome: "Anônimo",
    titulo: "Reforma_da_loja",
    conversa: { jid: "998877665544332@lid", humano: true, mensagens: [["contato", "tudo bem"]] },
  });
  await criarLead(banco, ctx, { nome: "Sem Conversa", telefone: "11977770000", etiquetas: ["frio"] });
  await criarLead(banco, vizinho, {
    nome: "João Vizinho",
    telefone: "11988884321",
    conversa: { jid: "5511988884321@s.whatsapp.net", mensagens: [["contato", "orçamento de pérgola"]] },
  });
});
afterAll(() => banco.fechar());

describe("busca única: o mesmo termo acha a mesma pessoa no Kanban e na caixa", () => {
  it.each([
    ["nome sem acento e sem a palavra do meio", "joao conceicao", "João da Conceição"],
    ["últimos dígitos do telefone", "4321", "João da Conceição"],
    ["telefone digitado sem o 9", "(11) 8888-4321", "João da Conceição"],
    ["número que só existe na conversa", "7777-6666", "Ana 100%"],
    ["número da conversa digitado com o 9", "(21) 97777-6666", "Ana 100%"],
    ["palavra escrita na conversa, sem acento", "pergola", "João da Conceição"],
    ["título do negócio", "reforma", "Anônimo"],
    ["% é texto", "100%", "Ana 100%"],
    ["_ é texto", "reforma_da", "Anônimo"],
  ])("%s", async (_, termo, nome) => {
    expect(await noQuadro({ busca: termo })).toEqual([nome]);
    expect(await naCaixa(termo)).toEqual([nome]);
  });

  it("não acha pelo identificador anônimo, nem trata % e _ como curinga", async () => {
    for (const termo of ["998877", "o%o", "a_a", "nada disso"]) {
      expect(await noQuadro({ busca: termo }), termo).toEqual([]);
      expect(await naCaixa(termo), termo).toEqual([]);
    }
  });

  it("o seletor de contato acha por nome e por telefone", async () => {
    expect(dado(await opcoesDeContato(ctx, "conceicao")).map((c) => c.nome)).toEqual(["João da Conceição"]);
    expect(dado(await opcoesDeContato(ctx, "7777-0000")).map((c) => c.nome)).toEqual(["Sem Conversa"]);
  });
});

describe("filtros do Kanban", () => {
  it("cada filtro separa o que diz e dois filtros valem juntos", async () => {
    expect(await noQuadro({ etiquetas: ["quente"] })).toEqual(["Ana 100%", "João da Conceição"]);
    expect(await noQuadro({ etiquetas: ["vip", "frio"] })).toEqual(["João da Conceição", "Sem Conversa"]);
    expect(await noQuadro({ etiquetas: ["quente"], origem: "indicacao" })).toEqual(["Ana 100%"]);
    expect(await noQuadro({ etiquetas: ["frio"], origem: "indicacao" })).toEqual([]);
    expect(await noQuadro({ responsavel: ctx.userId })).toEqual(["João da Conceição"]);
    expect(await noQuadro({ responsavel: "sem", etiquetas: ["quente"] })).toEqual(["Ana 100%"]);
    expect(await noQuadro({ situacoes: ["nao_lidas"] })).toEqual(["João da Conceição"]);
    expect(await noQuadro({ atendimento: "sem_conversa" })).toEqual(["Sem Conversa"]);
  });

  it("parado segue o prazo da etapa e período segue a criação", async () => {
    const depois = new Date(Date.now() + 15 * 86_400_000);
    const nomes = async (f: Partial<FiltrosDoQuadro>, agora: Date) =>
      dado(await carregarQuadro(ctx, null, { filtros: filtro(f), agora })).colunas.reduce(
        (s, c) => s + c.total,
        0,
      );
    const prazos = await banco.db
      .selectFrom("etapas")
      .select(["id", "prazo_dias"])
      .where("funil_id", "=", funilId)
      .execute();
    const passou = (id: string) => 15 > (prazos.find((p) => p.id === id)?.prazo_dias ?? 14);
    expect(await nomes({ situacoes: ["parados"] }, new Date())).toBe(0);
    expect(await nomes({ situacoes: ["parados"] }, depois)).toBe(
      (passou(etapas[0]!.id) ? 3 : 0) + (passou(etapas[1]!.id) ? 1 : 0),
    );
    expect([
      await nomes({ periodo: 7 }, new Date()),
      await nomes({ periodo: 7 }, depois),
      await nomes({ periodo: 30 }, depois),
    ]).toEqual([4, 0, 4]);
  });

  it("esperando: o contato falou por último e a IA não está cuidando", async () => {
    expect(await noQuadro({ situacoes: ["esperando"] })).toEqual(["Anônimo", "João da Conceição"]);
    expect(await noQuadro({ atendimento: "ia" })).toEqual([]);
    const config = { workspace_id: ctx.workspaceId, ligado: true, modelo: "modelo-de-teste" };
    await banco.db
      .insertInto("sdr_config")
      .values({ ...config, modo: "real" })
      .execute();
    // Com o SDR ligado, só espera a equipe quem a equipe assumiu.
    expect(await noQuadro({ situacoes: ["esperando"] })).toEqual(["Anônimo"]);
    expect(await noQuadro({ atendimento: "ia" })).toEqual(["Ana 100%", "João da Conceição"]);
    expect(await noQuadro({ atendimento: "equipe" })).toEqual(["Anônimo"]);
    // Em teste, a IA só atende os números de teste.
    await banco.db
      .updateTable("sdr_config")
      .set({ modo: "teste", numeros_teste: ["5511988884321"] })
      .execute();
    expect(await noQuadro({ atendimento: "ia" })).toEqual(["João da Conceição"]);
    await banco.db.deleteFrom("sdr_config").execute();
  });

  it("o cartão traz telefone, etiquetas e a prévia da conversa", async () => {
    const q = dado(await carregarQuadro(ctx, null, { filtros: filtro({ busca: "conceicao" }) }));
    expect(q.colunas[0]?.cartoes[0]).toMatchObject({
      telefone: "5511988884321",
      etiquetas: ["quente", "vip"],
      conversa: { previa: "Quero um orçamento de pérgola", deQuem: "contato", naoLidas: 1, esperando: true },
    });
    expect(q.colunas[0]?.somaCentavos).toBe(10_000);
    expect(q.opcoes).toEqual({ etiquetas: ["frio", "quente", "vip"], origens: ["indicacao", "site"] });
  });
});

describe("isolamento entre espaços", () => {
  it("o vizinho não acha, não abre e não muda nada por nenhuma função nova", async () => {
    expect(await noQuadro({ busca: "pergola" }, vizinho)).toEqual(["João Vizinho"]);
    expect(await naCaixa("4321", vizinho)).toEqual(["João Vizinho"]);
    const conversa = dado(await listarConversas(ctx, { busca: "conceicao" })).itens[0]!;
    const negado = { ok: false, error: { code: "nao_encontrado" } };
    expect(await sincronizarConversa(vizinho, { conversaId: conversa.id, versao: "x" })).toMatchObject(
      negado,
    );
    expect(await carregarSaude(vizinho, funilId)).toMatchObject(negado);
    expect(
      await definirEtiquetas(vizinho, { contatoId: conversa.contatoId, etiquetas: ["x"] }),
    ).toMatchObject(negado);
    expect(
      await carregarMaisCartoes(vizinho, {
        etapaId: etapas[0]!.id,
        cursor: { posicao: -1, id: conversa.id },
        filtros: FILTROS_VAZIOS,
      }),
    ).toMatchObject(negado);
    const mensagem = dado(await abrirConversa(ctx, conversa.id)).mensagens.at(-1)!;
    expect(
      dado(await mensagensAnteriores(vizinho, { conversaId: conversa.id, antesDe: mensagem.id })).mensagens,
    ).toEqual([]);
  });

  it("a função de busca do banco só devolve o espaço da transação, e nada sem espaço", async () => {
    const chamar = sql<{
      id: string;
    }>`select open_crm_buscar_contatos('%jo%', '%orcamento%', array['%4321%'], true) as id`;
    const negocios = sql<{
      id: string;
    }>`select open_crm_buscar_negocios('%jo%', '%orcamento%', array['%4321%']) as id`;
    expect((await chamar.execute(banco.db)).rows).toEqual([]);
    expect((await negocios.execute(banco.db)).rows).toEqual([]);
    const donos = await comEspaco(vizinho, async (trx) => (await chamar.execute(trx)).rows.map((r) => r.id));
    const reais = await banco.db
      .selectFrom("contatos")
      .select("id")
      .where("workspace_id", "=", vizinho.workspaceId)
      .execute();
    expect([...new Set(donos)]).toEqual(reais.map((r) => r.id));
  });
});

describe("mover com a coluna pela metade na tela", () => {
  it("depoisDe põe o cartão logo abaixo do escolhido; topo, fim e vizinho que sumiu", async () => {
    const c = await espacoComFunil(banco, "Mover");
    const [e1, e2] = dado(await listarFunis(c))[0]!.etapas;
    // O mais novo entra no topo: criando de D a A, a coluna fica ABCD.
    const ids: string[] = [];
    for (const titulo of ["D", "C", "B", "A"])
      ids.unshift(dado(await salvarNegocio(c, { titulo, etapaId: e2!.id })).id);
    const x = dado(await salvarNegocio(c, { titulo: "X", etapaId: e1!.id })).id;
    const ordem = async () =>
      dado(await carregarQuadro(c, null))
        .colunas[1]!.cartoes.map((k) => k.titulo)
        .join("");
    dado(await moverNegocio(c, { id: x, etapaId: e2!.id, depoisDe: ids[1] }));
    expect(await ordem()).toBe("ABXCD");
    dado(await moverNegocio(c, { id: x, etapaId: e2!.id, depoisDe: null }));
    expect(await ordem()).toBe("XABCD");
    dado(await moverNegocio(c, { id: x, etapaId: e2!.id, depoisDe: ids[3] }));
    expect(await ordem()).toBe("ABCDX");
    dado(await moverNegocio(c, { id: ids[0], etapaId: e1!.id }));
    dado(await moverNegocio(c, { id: ids[1], etapaId: e2!.id, depoisDe: ids[0] }));
    expect(await ordem()).toBe("BCDX");
  });

  it("renumera quando a folga entre os vizinhos acaba, sem trocar a ordem", async () => {
    const c = await espacoComFunil(banco, "Folga");
    const e = dado(await listarFunis(c))[0]!.etapas[0]!;
    // O que se move tem o maior id: sem renumerar, o empate de posição o deixaria no fim, não no meio.
    const novos = await Promise.all(
      ["A", "B", "X"].map(async (titulo) => dado(await salvarNegocio(c, { titulo, etapaId: e.id })).id),
    );
    const [primeiro, segundo, x] = novos.sort();
    await banco.db
      .updateTable("negocios")
      .set({ posicao: 5 })
      .where("id", "in", [primeiro!, segundo!])
      .execute();
    dado(await moverNegocio(c, { id: x, etapaId: e.id, depoisDe: primeiro }));
    expect(dado(await carregarQuadro(c, null)).colunas[0]!.cartoes.map((k) => k.id)).toEqual([
      primeiro,
      x,
      segundo,
    ]);
  });
});

describe("saúde do funil", () => {
  it("conta até onde cada negócio chegou, onde se perdeu e quem espera", async () => {
    const c = await espacoComFunil(banco, "Saude");
    const es = dado(await listarFunis(c))[0]!.etapas;
    const f = dado(await listarFunis(c))[0]!.id;
    const novo = async (titulo: string) => dado(await salvarNegocio(c, { titulo, valor: "10" })).id;
    await novo("parado na primeira");
    const voltou = await novo("foi à terceira e voltou");
    dado(await moverNegocio(c, { id: voltou, etapaId: es[2]!.id }));
    dado(await moverNegocio(c, { id: voltou, etapaId: es[0]!.id }));
    const perdido = await novo("perdido na segunda");
    dado(await moverNegocio(c, { id: perdido, etapaId: es[1]!.id }));
    dado(await fecharNegocio(c, { id: perdido, resultado: "perdido", motivo: "Preço" }));
    const ganho = await novo("ganho direto");
    dado(await fecharNegocio(c, { id: ganho, resultado: "ganho" }));
    await criarLead(banco, c, { nome: "Rita", conversa: { jid: "5511955554444@s.whatsapp.net" } });

    const s = dado(await carregarSaude(c, f));
    expect([s.total, s.ganhos, s.perdidos]).toEqual([5, 1, 1]);
    expect(s.etapas.map((e) => e.agora)).toEqual([3, ...es.slice(1).map(() => 0)]);
    // Quem voltou conta até a terceira; o ganho conta em todas.
    expect(s.etapas.map((e) => e.chegaram)).toEqual([5, 3, 2, ...es.slice(3).map(() => 1)]);
    expect(s.etapas.map((e) => e.perdidos)).toEqual([0, 1, ...es.slice(2).map(() => 0)]);
    expect([s.valorAbertoCentavos, s.valorGanhoCentavos]).toEqual([2000, 1000]);
    expect(s.motivos).toEqual([{ motivo: "Preço", quantos: 1 }]);
    expect([s.espera.quantos, s.espera.maisAntigo?.nome]).toEqual([1, "Rita"]);
    expect(dado(await carregarSaude(c, f, { filtros: filtro({ busca: "rita" }) })).total).toBe(1);
  });
});

describe("caixa de entrada: filtros, versão e etiquetas", () => {
  it("filtra por não lidas, etapa e etiqueta, com a etapa do negócio na linha", async () => {
    const nomes = async (f: Parameters<typeof listarConversas>[1]) =>
      dado(await listarConversas(ctx, f))
        .itens.map((i) => i.nome)
        .sort();
    await banco.db
      .updateTable("conversas")
      .set({ nao_lidas: 2 })
      .where("jid", "=", "552177776666@s.whatsapp.net")
      .execute();
    expect(await nomes({ filtro: "nao_lidas" })).toEqual(["Ana 100%"]);
    expect(await nomes({ etapaId: etapas[1]!.id })).toEqual(["Ana 100%"]);
    expect(await nomes({ etiqueta: "vip" })).toEqual(["João da Conceição"]);
    expect(await nomes({ filtro: "esperando" })).toEqual(["Anônimo", "João da Conceição"]);
    expect(dado(await listarConversas(ctx, { busca: "ana 100" })).itens[0]?.negocio?.etapaId).toBe(
      etapas[1]!.id,
    );
  });

  it("sincronizar devolve null sem mudança e a conversa quando o envio muda de estado; a versão do espaço acompanha", async () => {
    const id = dado(await listarConversas(ctx, { busca: "ana 100" })).itens[0]!.id;
    const aberta = dado(await abrirConversa(ctx, id));
    expect(dado(await sincronizarConversa(ctx, { conversaId: id, versao: aberta.versao }))).toBeNull();
    const espaco = dado(await versaoDoEspaco(ctx));
    expect(dado(await versaoDoEspaco(ctx))).toBe(espaco);
    await banco.db
      .updateTable("mensagens")
      .set({ status: "falhou" })
      .where("id", "=", aberta.mensagens.at(-1)!.id)
      .execute();
    expect(
      dado(await sincronizarConversa(ctx, { conversaId: id, versao: aberta.versao }))?.mensagens.at(-1)
        ?.status,
    ).toBe("falhou");
    await banco.db.updateTable("conversas").set({ nao_lidas: 1 }).where("id", "=", id).execute();
    expect(dado(await versaoDoEspaco(ctx))).not.toBe(espaco);
  });

  it("trocar etiquetas não mexe em nenhum outro campo e registra só as novas", async () => {
    const { contatoId } = dado(await listarConversas(ctx, { busca: "conceicao" })).itens[0]!;
    const antes = dado(await obterContato(ctx, contatoId)).contato;
    expect(dado(await definirEtiquetas(ctx, { contatoId, etiquetas: ["VIP", "novo"] })).etiquetas).toEqual([
      "vip",
      "novo",
    ]);
    const depois = dado(await obterContato(ctx, contatoId));
    expect(depois.contato).toEqual({
      ...antes,
      etiquetas: ["vip", "novo"],
      atualizado_em: depois.contato.atualizado_em,
    });
    expect(
      depois.eventos
        .filter((e) => e.tipo === "etiqueta_adicionada")
        .map((e) => e.texto)
        .sort(),
    ).toEqual(["novo", "quente", "vip"]);
  });
});
