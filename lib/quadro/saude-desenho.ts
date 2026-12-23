export type Trapezio = { pontos: string; largura: number };

export function desenharFunil(quantidades: number[], largura: number, altura: number): Trapezio[] {
  const maior = Math.max(1, ...quantidades);
  const minimo = largura / 6;
  const larguras = quantidades.map((quantidade) => Math.max(minimo, (quantidade / maior) * largura));
  return larguras.map((topo, indice) => {
    const base = larguras[indice + 1] ?? topo * 0.75;
    const xTopo = (largura - topo) / 2;
    const xBase = (largura - base) / 2;
    return {
      pontos: `${xTopo},0 ${xTopo + topo},0 ${xBase + base},${altura} ${xBase},${altura}`,
      largura: topo,
    };
  });
}

export function porcentagemDeAvanco(chegaram: number, avancaram: number): string {
  return chegaram === 0 ? "—" : `${Math.round((avancaram / chegaram) * 100)}%`;
}
