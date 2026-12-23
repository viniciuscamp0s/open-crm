import { describe, expect, it } from "vitest";
import { haQuanto, horaCurta, iniciais } from "@/lib/quadro/tempo";
import { numerosDaBusca } from "@/lib/telefone";
import { padraoDeNome } from "@/lib/texto";

describe("textos curtos do cartão", () => {
  const agora = new Date("2026-06-10T15:00:00Z");
  it("hora no dia, data fora dele, no fuso da instalação", () => {
    expect(horaCurta(new Date("2026-06-10T13:05:00Z"), agora)).toBe("10:05");
    // 01h UTC do dia 10 ainda é dia 9 em São Paulo.
    expect(horaCurta(new Date("2026-06-10T01:00:00Z"), agora)).toBe("09/06");
    expect(horaCurta(new Date("2025-12-03T15:00:00Z"), agora)).toBe("03/12/25");
  });
  it("há quanto tempo e iniciais", () => {
    const ha = (min: number) => haQuanto(new Date(agora.getTime() - min * 60_000), agora);
    expect([ha(0), ha(59), ha(60), ha(1439), ha(1440), ha(2880)]).toEqual([
      "agora",
      "há 59 min",
      "há 1 h",
      "há 23 h",
      "há 1 dia",
      "há 2 dias",
    ]);
    expect(["Maria de Souza", "ana", "5511", "Zé (loja)"].map(iniciais)).toEqual(["MS", "A", "?", "Z"]);
  });
});

describe("termos da busca", () => {
  it("número entra com e sem o 9; texto com letra não é telefone; menos de 3 dígitos não busca", () => {
    expect(numerosDaBusca("(11) 8888-7777")).toEqual(["1188887777", "5511988887777", "551188887777"]);
    expect(numerosDaBusca("4321")).toEqual(["4321"]);
    expect(numerosDaBusca("casa 123")).toEqual([]);
    expect(numerosDaBusca("12")).toEqual([]);
  });
  it("nome aceita palavra no meio e escapa curinga", () => {
    expect(padraoDeNome("  João   Silva ")).toBe("%joao%silva%");
    expect(padraoDeNome("100%_")).toBe("%100\\%\\_%");
  });
});
