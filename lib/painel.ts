// Números do painel do funil a partir dos totais que o banco devolve (server/crm/painel.ts).
// Puro: as divisões por zero e os arredondamentos moram aqui, com teste.

export type TotaisPainel = {
  abertos: number;
  valorAbertoCentavos: number;
  ganhosNoPeriodo: number;
  valorGanhoCentavos: number;
  perdidosNoPeriodo: number;
  parados: number;
  previstosQuantidade: number;
  previstosValorCentavos: number;
  /** Soma de valor × probabilidade da etapa, só dos abertos. */
  valorPonderadoCentavos: number;
};

export type NumerosPainel = TotaisPainel & {
  /** Ganhos ÷ (ganhos + perdidos) no período, de 0 a 100, com uma casa. null sem nenhum fechamento. */
  conversaoPercentual: number | null;
  ticketMedioCentavos: number | null;
};

export function calcularPainel(t: TotaisPainel): NumerosPainel {
  const fechados = t.ganhosNoPeriodo + t.perdidosNoPeriodo;
  return {
    ...t,
    conversaoPercentual: fechados === 0 ? null : Math.round((t.ganhosNoPeriodo / fechados) * 1000) / 10,
    ticketMedioCentavos:
      t.ganhosNoPeriodo === 0 ? null : Math.round(t.valorGanhoCentavos / t.ganhosNoPeriodo),
  };
}

export const PERIODOS_DIAS = [7, 30, 90] as const;
export type PeriodoDias = (typeof PERIODOS_DIAS)[number];

export function lerPeriodo(valor: unknown): PeriodoDias {
  const n = Number(valor);
  return (PERIODOS_DIAS as readonly number[]).includes(n) ? (n as PeriodoDias) : 30;
}

/** Negócio parado: aberto há mais dias na etapa do que o prazo dela (sem prazo, usa o padrão). */
export const DIAS_PARADO_PADRAO = 14;
