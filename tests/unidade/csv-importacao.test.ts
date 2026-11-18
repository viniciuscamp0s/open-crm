import { describe, expect, it } from "vitest";
import type { DefinicaoCampo } from "@/lib/campos";
import { escreverCsv, lerCsv } from "@/lib/csv";
import { lerData, planejarImportacao, sugerirMapeamento } from "@/lib/importacao";

describe("CSV", () => {
  it("lê ; com BOM, aspas, aspas dobradas e quebra de linha dentro de aspas", () => {
    const t = lerCsv('﻿Nome;Notas\r\nAna;"disse ""oi""; tchau"\r\nBia;"linha 1\nlinha 2"\r\n\r\n');
    expect(t.separador).toBe(";");
    expect(t.cabecalho).toEqual(["Nome", "Notas"]);
    expect(t.linhas).toEqual([
      ["Ana", 'disse "oi"; tchau'],
      ["Bia", "linha 1\nlinha 2"],
    ]);
  });

  it("detecta vírgula", () => {
    expect(lerCsv("a,b\n1,2").linhas).toEqual([["1", "2"]]);
  });

  it("escreve com BOM e protege contra fórmula", () => {
    const csv = escreverCsv(
      ["Nome", "Obs"],
      [
        ["=HYPERLINK(1)", "a;b"],
        ["-10", null],
      ],
    );
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain('\'=HYPERLINK(1);"a;b"');
    expect(csv).toContain("'-10;");
    expect(lerCsv(csv).linhas[0]).toEqual(["'=HYPERLINK(1)", "a;b"]);
  });
});

describe("importação (parte pura)", () => {
  const defs: DefinicaoCampo[] = [
    { id: "1", chave: "porte", rotulo: "Porte", tipo: "selecao", opcoes: [{ id: "p", rotulo: "Pequeno" }] },
  ];

  it("sugere o destino pelo cabeçalho, com sinônimos", () => {
    expect(sugerirMapeamento(["Nome", "WhatsApp", "E-mail", "Porte", "Outra"], "contato", defs)).toEqual({
      0: "nome",
      1: "telefone",
      2: "email",
      3: "campo:porte",
    });
  });

  it("relatório por linha: o que entra e o motivo de cada erro", () => {
    const tabela = lerCsv(
      "Nome;Telefone;Porte\nAna;11 98888-7777;pequeno\n;11 97777-6666;\nCaio;123;\nDani;;grande",
    );
    const plano = planejarImportacao(tabela, "contato", { 0: "nome", 1: "telefone", 2: "campo:porte" }, defs);
    expect(plano[0]).toEqual({
      linha: 2,
      ok: true,
      fixos: { nome: "Ana", telefone: "5511988887777" },
      campos: { porte: "p" },
    });
    expect(plano[1]).toMatchObject({ linha: 3, ok: false, erro: "nome vazio" });
    expect(plano[2]).toMatchObject({ linha: 4, ok: false });
    expect((plano[2] as { erro: string }).erro).toMatch(/telefone inválido/);
    expect((plano[3] as { erro: string }).erro).toMatch(/Porte inválido/);
  });

  it("datas brasileiras e ISO", () => {
    expect(lerData("31/12/2026")).toBe("2026-12-31");
    expect(lerData("1/2/2026")).toBe("2026-02-01");
    expect(lerData("2026-02-30")).toBeNull();
  });
});
