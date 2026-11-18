// Ordem dos cartões numa coluna: cada negócio tem uma posição decimal. Soltar um cartão entre dois outros
// grava a média das posições vizinhas, então mover um cartão é um único update. Quando a folga entre
// vizinhos fica pequena demais, a coluna inteira é renumerada (precisaRenumerar).

export const PASSO = 1024;
const FOLGA_MINIMA = 1e-6;

/**
 * Posição para um cartão solto entre `antes` (o de cima) e `depois` (o de baixo).
 * Sem vizinho de cima: vai para o topo. Sem vizinho de baixo: vai para o fim.
 */
export function posicaoEntre(antes: number | null, depois: number | null): number {
  if (antes === null && depois === null) return PASSO;
  if (antes === null) return (depois as number) - PASSO;
  if (depois === null) return antes + PASSO;
  return (antes + depois) / 2;
}

export function precisaRenumerar(antes: number | null, depois: number | null): boolean {
  return antes !== null && depois !== null && Math.abs(depois - antes) < FOLGA_MINIMA;
}

/** Posições novas, bem espaçadas, na ordem atual da coluna. */
export function renumerar(ids: string[]): { id: string; posicao: number }[] {
  return ids.map((id, i) => ({ id, posicao: (i + 1) * PASSO }));
}
