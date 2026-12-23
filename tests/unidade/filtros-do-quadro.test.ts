import { describe, expect, it } from "vitest";
import { FILTROS_VAZIOS, type FiltrosDoQuadro, filtrosParaQuery, lerFiltros, quantosFiltros } from "@/lib/quadro/filtros";

describe("filtros do quadro", () => {
  it("faz ida e volta dos valores preenchidos", () => {
    const filtros = {
      busca: "Maria",
      responsavel: "sem",
      etiquetas: ["cliente vip", "quente"],
      origem: "site",
      atendimento: "equipe" as const,
      situacoes: ["parados", "esperando"] as FiltrosDoQuadro["situacoes"],
      periodo: 30 as const,
    };

    expect(lerFiltros(Object.fromEntries(filtrosParaQuery(filtros)))).toEqual({
      ...filtros,
      etiquetas: ["quente"],
      situacoes: ["esperando"],
    });
    const query = filtrosParaQuery(filtros);
    expect(query.getAll("etiqueta")).toEqual(["cliente vip", "quente"]);
    expect(query.getAll("situacao")).toEqual(["parados", "esperando"]);
    expect(
      lerFiltros(
        Object.fromEntries(
          [...new Set(query.keys())].map((chave) => {
            const todos = query.getAll(chave);
            return [chave, todos.length === 1 ? todos[0] : todos];
          }),
        ),
      ),
    ).toEqual(filtros);
  });

  it("transforma valor invalido em filtro vazio", () => {
    expect(
      lerFiltros({
        busca: 1 as unknown as string,
        responsavel: "",
        etiqueta: ["", "a,b"],
        origem: ["site"],
        atendimento: "robo",
        situacao: ["parados", "qualquer"],
        periodo: "365",
      }),
    ).toEqual({ ...FILTROS_VAZIOS, situacoes: ["parados"] });
  });

  it("aplica limites, remove repetidos e conta cada grupo preenchido", () => {
    const filtros = lerFiltros({
      busca: " x ".repeat(80),
      etiqueta: [...Array.from({ length: 12 }, (_, i) => ` E${i} `), "e0"],
      situacao: ["parados", "parados", "nao_lidas", "esperando"],
      responsavel: "usuario-1",
      origem: "indicacao",
      atendimento: "ia",
      periodo: "7",
    });

    expect(filtros.busca).toHaveLength(100);
    expect(filtros.etiquetas).toEqual(Array.from({ length: 10 }, (_, i) => `e${i}`));
    expect(filtros.situacoes).toEqual(["parados", "nao_lidas", "esperando"]);
    expect(quantosFiltros(filtros)).toBe(7);
    expect(quantosFiltros(FILTROS_VAZIOS)).toBe(0);
  });
});
