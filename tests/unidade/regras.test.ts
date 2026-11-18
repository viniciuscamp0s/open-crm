import { describe, expect, it } from "vitest";
import { baldeDaTarefa, deCampoDataHora, diaLocal, diasEntre, paraCampoDataHora } from "@/lib/agenda";
import {
  aplicarValores,
  camposFaltando,
  chaveDoRotulo,
  type DefinicaoCampo,
  validarValor,
} from "@/lib/campos";
import { centavosParaCampo, formatarReais, paraCentavos } from "@/lib/dinheiro";
import { esperaDaTentativa } from "@/lib/fila";
import { PASSO, posicaoEntre, precisaRenumerar, renumerar } from "@/lib/kanban";
import { contraste, corDoTextoSobre, lerMarca, logoValida } from "@/lib/marca";
import { calcularPainel, lerPeriodo } from "@/lib/painel";
import { pode, podeMudarPapel } from "@/lib/papeis";
import { redigir } from "@/lib/redigir";
import { formatarTelefone, normalizarTelefone } from "@/lib/telefone";
import { escaparLike, normalizarBusca, normalizarEmail } from "@/lib/texto";

describe("telefone", () => {
  it.each([
    ["(11) 98888-7777", "5511988887777"],
    ["11 8888-7777", "5511988887777"], // celular antigo ganha o 9
    ["+55 11 98888-7777", "5511988887777"],
    ["5511988887777", "5511988887777"],
    ["0055 21 3333-4444", "552133334444"], // fixo fica com 8
    ["+1 415 555 2671", "14155552671"], // outro país, com +, fica como veio
  ])("%s → %s", (entrada, esperado) => expect(normalizarTelefone(entrada)).toBe(esperado));

  it.each([
    "123",
    "(00) 98888-7777",
    "11 18888-7777",
    "4155552671000000",
    "11 988887777x9",
  ])("recusa %s", (entrada) => {
    expect(normalizarTelefone(entrada)).toBeNull();
  });

  it("formata para a tela", () => {
    expect(formatarTelefone("5511988887777")).toBe("+55 (11) 98888-7777");
    expect(formatarTelefone("14155552671")).toBe("+14155552671");
    expect(formatarTelefone(null)).toBe("");
  });
});

describe("dinheiro em centavos", () => {
  it.each([
    ["1.234,56", 123456],
    ["1234,56", 123456],
    ["1234.56", 123456],
    ["R$ 10", 1000],
    ["1.234", 123400],
    ["0,5", 50],
    ["10,", 1000],
  ])("%s → %d", (entrada, esperado) => expect(paraCentavos(entrada)).toBe(esperado));

  it("recusa texto, negativo e valor gigante", () => {
    expect(paraCentavos("abc")).toBeNull();
    expect(paraCentavos("-5")).toBeNull();
    expect(paraCentavos("9999999999999999")).toBeNull();
  });

  it("formata", () => {
    expect(formatarReais(123456).replace(/\s/g, " ")).toBe("R$ 1.234,56");
    expect(centavosParaCampo(123456)).toBe("1234,56");
  });
});

describe("texto", () => {
  it("busca sem acento e sem caixa", () =>
    expect(normalizarBusca("  JOÃO  da Sílva ")).toBe("joao da silva"));
  it("escapa coringas do LIKE", () => expect(escaparLike("50%_a\\b")).toBe("50\\%\\_a\\\\b"));
  it("e-mail", () => {
    expect(normalizarEmail(" Ana@Exemplo.COM ")).toBe("ana@exemplo.com");
    expect(normalizarEmail("")).toBeNull();
    expect(normalizarEmail("sem-arroba")).toBeUndefined();
  });
});

const defs: DefinicaoCampo[] = [
  {
    id: "1",
    chave: "origem",
    rotulo: "Origem",
    tipo: "selecao",
    opcoes: [{ id: "a1", rotulo: "Indicação" }],
  },
  { id: "2", chave: "orcamento", rotulo: "Orçamento", tipo: "moeda", opcoes: [] },
  { id: "3", chave: "visita", rotulo: "Visita", tipo: "data", opcoes: [] },
  { id: "4", chave: "aceita", rotulo: "Aceita", tipo: "sim_nao", opcoes: [] },
];

describe("campos personalizados", () => {
  it("valida e normaliza por tipo", () => {
    expect(validarValor(defs[0]!, "indicacao")).toEqual({ ok: true, valor: "a1" });
    expect(validarValor(defs[1]!, "1.500,00")).toEqual({ ok: true, valor: 150000 });
    expect(validarValor(defs[2]!, "2026-02-30")).toEqual({ ok: false });
    expect(validarValor(defs[3]!, "Não")).toEqual({ ok: true, valor: false });
    expect(validarValor(defs[0]!, "")).toEqual({ ok: true, valor: null });
  });

  it("aplica só o que veio, apaga o vazio e devolve as chaves inválidas", () => {
    expect(
      aplicarValores(defs, { origem: "a1", visita: "2026-01-01" }, { visita: "", aceita: "sim" }),
    ).toEqual({
      ok: true,
      valores: { origem: "a1", aceita: true },
    });
    expect(aplicarValores(defs, {}, { visita: "ontem", orcamento: "x" })).toEqual({
      ok: false,
      invalidos: ["orcamento", "visita"],
    });
  });

  it("obrigatório por etapa: lista o que falta", () => {
    expect(
      camposFaltando([{ chave: "origem" }, { chave: "aceita" }], { origem: "a1", aceita: false }),
    ).toEqual([]);
    expect(camposFaltando([{ chave: "origem" }, { chave: "visita" }], { origem: " " })).toEqual([
      "origem",
      "visita",
    ]);
  });

  it("chave nasce do rótulo", () => {
    expect(chaveDoRotulo("Origem do Lead!")).toBe("origem_do_lead");
    expect(chaveDoRotulo("2º contato")).toBe("campo_2_contato");
  });
});

describe("kanban", () => {
  it("posição entre vizinhos", () => {
    expect(posicaoEntre(null, null)).toBe(PASSO);
    expect(posicaoEntre(null, 100)).toBe(100 - PASSO);
    expect(posicaoEntre(100, null)).toBe(100 + PASSO);
    expect(posicaoEntre(100, 200)).toBe(150);
  });
  it("renumera quando a folga acaba", () => {
    expect(precisaRenumerar(1, 1 + 1e-9)).toBe(true);
    expect(precisaRenumerar(1, 2)).toBe(false);
    expect(renumerar(["a", "b"])).toEqual([
      { id: "a", posicao: PASSO },
      { id: "b", posicao: 2 * PASSO },
    ]);
  });
});

describe("agenda no fuso de Brasília", () => {
  const agora = new Date("2026-11-18T13:00:00Z"); // 10h em Brasília
  it("dia local vira à meia-noite local, não à meia-noite UTC", () => {
    expect(diaLocal(new Date("2026-11-19T02:30:00Z"))).toBe("2026-11-18");
  });
  it("campo data-hora vai e volta", () => {
    const instante = deCampoDataHora("2026-11-18T15:30");
    expect(instante?.toISOString()).toBe("2026-11-18T18:30:00.000Z");
    expect(paraCampoDataHora(instante!)).toBe("2026-11-18T15:30");
    expect(deCampoDataHora("ontem")).toBeNull();
  });
  it("baldes", () => {
    expect(baldeDaTarefa({ vence_em: "2026-11-18T12:00:00Z", concluida_em: null }, agora)).toBe("atrasadas");
    expect(baldeDaTarefa({ vence_em: "2026-11-19T02:00:00Z", concluida_em: null }, agora)).toBe("hoje");
    expect(baldeDaTarefa({ vence_em: "2026-11-19T03:30:00Z", concluida_em: null }, agora)).toBe("proximas");
    expect(baldeDaTarefa({ vence_em: null, concluida_em: null }, agora)).toBe("sem_prazo");
    expect(baldeDaTarefa({ vence_em: null, concluida_em: "2026-11-01T00:00:00Z" }, agora)).toBe("concluidas");
  });
  it("dias entre", () => expect(diasEntre("2026-11-01", "2026-11-18")).toBe(17));
});

describe("painel", () => {
  const base = {
    abertos: 4,
    valorAbertoCentavos: 1000,
    valorPonderadoCentavos: 500,
    parados: 1,
    previstosQuantidade: 0,
    previstosValorCentavos: 0,
    ganhosNoPeriodo: 0,
    valorGanhoCentavos: 0,
    perdidosNoPeriodo: 0,
  };
  it("sem fechamento, conversão e ticket ficam vazios (nunca divide por zero)", () => {
    const n = calcularPainel(base);
    expect(n.conversaoPercentual).toBeNull();
    expect(n.ticketMedioCentavos).toBeNull();
  });
  it("conversão com uma casa e ticket médio", () => {
    const n = calcularPainel({
      ...base,
      ganhosNoPeriodo: 1,
      perdidosNoPeriodo: 2,
      valorGanhoCentavos: 30000,
    });
    expect(n.conversaoPercentual).toBe(33.3);
    expect(n.ticketMedioCentavos).toBe(30000);
  });
  it("período só aceita 7, 30 ou 90", () => {
    expect(lerPeriodo("7")).toBe(7);
    expect(lerPeriodo("365")).toBe(30);
  });
});

describe("marca", () => {
  it("texto legível sobre a cor escolhida", () => {
    expect(corDoTextoSobre("#2563eb")).toBe("#ffffff");
    expect(corDoTextoSobre("#fde047")).toBe("#111827");
    expect(contraste("#ffffff", "#000000")).toBeCloseTo(21, 0);
  });
  it("logo só PNG, JPG ou WEBP pequeno; SVG recusado", () => {
    expect(logoValida("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(logoValida("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(logoValida(`data:image/png;base64,${"A".repeat(400_000)}`)).toBe(false);
  });
  it("valor ruim no banco cai no padrão", () => {
    expect(lerMarca({ nome: "", cor: "azul", logo: "javascript:1" })).toEqual({
      nome: "OPEN-CRM",
      cor: "#2563eb",
      logo: null,
    });
  });
});

describe("papéis", () => {
  it("membro trabalha, não configura nem exporta", () => {
    expect(pode("membro", "trabalhar")).toBe(true);
    expect(pode("membro", "configurar")).toBe(false);
    expect(pode("membro", "exportar")).toBe(false);
    expect(pode(null, "trabalhar")).toBe(false);
  });
  it("admin não mexe no dono nem promove a dono", () => {
    expect(podeMudarPapel("admin", "membro", "admin")).toBe(true);
    expect(podeMudarPapel("admin", "dono", "membro")).toBe(false);
    expect(podeMudarPapel("admin", "membro", "dono")).toBe(false);
    expect(podeMudarPapel("dono", "dono", "admin")).toBe(true);
  });
});

describe("apoio", () => {
  it("log redige segredo em qualquer profundidade", () => {
    expect(redigir({ a: 1, senha: "x", dados: { apiKey: "y", lista: [{ token: "z" }] } })).toEqual({
      a: 1,
      senha: "[redigido]",
      dados: { apiKey: "[redigido]", lista: [{ token: "[redigido]" }] },
    });
  });
  it("espera da fila cresce e tem teto", () => {
    expect(esperaDaTentativa(1, 0.5)).toBe(60_000);
    expect(esperaDaTentativa(3, 0.5)).toBe(15 * 60_000);
    expect(esperaDaTentativa(99, 0.5)).toBe(120 * 60_000);
  });
});
