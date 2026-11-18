// Gasto de tokens do SDR por dia (docs/sdr.md). O dia vira à meia-noite do fuso da instalação. Puro.

/** "AAAA-MM-DD" do instante no fuso dado. */
export function diaNoFuso(instante: Date, fuso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    instante,
  );
}

export type SituacaoDoTeto = { usados: number; teto: number; porcento: number; atingido: boolean };

export function situacaoDoTeto(entrada: number, saida: number, teto: number): SituacaoDoTeto {
  const usados = entrada + saida;
  return {
    usados,
    teto,
    porcento: teto > 0 ? Math.min(100, Math.round((usados / teto) * 100)) : 100,
    atingido: usados >= teto,
  };
}

/** Os últimos n dias (o de hoje primeiro), para a tabela de gasto da tela. */
export function ultimosDias(hoje: Date, fuso: string, n: number): string[] {
  const dias: string[] = [];
  for (let i = 0; i < n; i++) dias.push(diaNoFuso(new Date(hoje.getTime() - i * 86_400_000), fuso));
  return [...new Set(dias)];
}
