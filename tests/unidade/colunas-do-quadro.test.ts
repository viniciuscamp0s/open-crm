import { describe, expect, it } from "vitest";
import { juntarPaginas, moverNaTela } from "@/lib/quadro/colunas";

const cartao = (id: string, posicao: number) => ({ id, posicao, valor_centavos: 100 });
const coluna = (
  id: string,
  cartoes: ReturnType<typeof cartao>[],
  total = cartoes.length,
  proximo: { posicao: number; id: string } | null = null,
) => ({
  etapa: { id },
  total,
  somaCentavos: total * 100,
  cartoes,
  proximo,
});
const ids = (c: { cartoes: { id: string }[] }) => c.cartoes.map((x) => x.id).join("");

describe("quadro na tela", () => {
  const colunas = [
    coluna("1", [cartao("a", 1), cartao("b", 2)], 50),
    coluna("2", [cartao("c", 1), cartao("d", 2)]),
  ];

  it("mover acerta lugar, total e soma nas duas colunas", () => {
    const [um, dois] = moverNaTela(colunas, { id: "a", etapaId: "2", depoisDe: "c" });
    expect([ids(um!), ids(dois!)]).toEqual(["b", "cad"]);
    expect([um!.total, um!.somaCentavos, dois!.total, dois!.somaCentavos]).toEqual([49, 4900, 3, 300]);
    expect(ids(moverNaTela(colunas, { id: "a", etapaId: "2", depoisDe: null })[1]!)).toBe("acd");
    expect(ids(moverNaTela(colunas, { id: "a", etapaId: "2", depoisDe: "sumiu" })[1]!)).toBe("acd");
  });

  it("mover dentro da coluna não muda total; cartão desconhecido não muda nada", () => {
    const [um] = moverNaTela(colunas, { id: "a", etapaId: "1", depoisDe: "b" });
    expect([ids(um!), um!.total]).toEqual(["ba", 50]);
    expect(moverNaTela(colunas, { id: "zz", etapaId: "1", depoisDe: null })).toBe(colunas);
  });

  it("a atualização mantém as páginas já carregadas e não repete cartão que mudou de coluna", () => {
    const naTela = [
      coluna("1", [cartao("a", 1), cartao("b", 2), cartao("e", 3), cartao("f", 4)], 50, {
        posicao: 4,
        id: "f",
      }),
      colunas[1]!,
    ];
    const novas = [
      coluna("1", [cartao("a", 1), cartao("b", 2)], 49, { posicao: 2, id: "b" }),
      coluna("2", [cartao("c", 1), cartao("d", 2), cartao("e", 3)]),
    ];
    const [um, dois] = juntarPaginas(novas, naTela);
    expect([ids(um!), um!.total, um!.proximo]).toEqual(["abf", 49, { posicao: 4, id: "f" }]);
    expect(ids(dois!)).toBe("cde");
  });
});
