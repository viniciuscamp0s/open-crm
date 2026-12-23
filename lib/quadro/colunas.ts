// Contas do quadro na tela, sem React: mover na hora (otimista) e juntar o que o servidor mandou de novo com as
// páginas que a pessoa já tinha carregado. Genérico para testar sem montar um cartão inteiro.

export type CartaoMinimo = { id: string; valor_centavos: number; posicao: number };
export type ColunaMinima<C extends CartaoMinimo> = {
  etapa: { id: string };
  total: number;
  somaCentavos: number;
  cartoes: C[];
  proximo: { posicao: number; id: string } | null;
};
export type Movimento = { id: string; etapaId: string; depoisDe: string | null };

export function moverNaTela<C extends CartaoMinimo, K extends ColunaMinima<C>>(
  colunas: K[],
  m: Movimento,
): K[] {
  const cartao = colunas.flatMap((c) => c.cartoes).find((c) => c.id === m.id);
  if (!cartao) return colunas;
  return colunas.map((coluna) => {
    const resto = coluna.cartoes.filter((c) => c.id !== m.id);
    const saiu = resto.length < coluna.cartoes.length;
    const entra = coluna.etapa.id === m.etapaId;
    if (!saiu && !entra) return coluna;
    const lugar = resto.findIndex((c) => c.id === m.depoisDe) + 1;
    const diferenca = Number(entra) - Number(saiu);
    return {
      ...coluna,
      total: coluna.total + diferenca,
      somaCentavos: coluna.somaCentavos + diferenca * cartao.valor_centavos,
      cartoes: entra ? [...resto.slice(0, lugar), cartao, ...resto.slice(lugar)] : resto,
    };
  });
}

/** Primeira página nova do servidor + as páginas já carregadas depois dela, sem repetir cartão. */
export function juntarPaginas<C extends CartaoMinimo, K extends ColunaMinima<C>>(
  novas: K[],
  naTela: K[],
): K[] {
  const doServidor = new Set(novas.flatMap((c) => c.cartoes.map((x) => x.id)));
  return novas.map((nova) => {
    const antes = naTela.find((c) => c.etapa.id === nova.etapa.id);
    const corte = nova.proximo;
    if (!antes || !corte || antes.cartoes.length <= nova.cartoes.length) return nova;
    const extras = antes.cartoes.filter((c) => !doServidor.has(c.id) && c.posicao >= corte.posicao);
    return extras.length ? { ...nova, cartoes: [...nova.cartoes, ...extras], proximo: antes.proximo } : nova;
  });
}
