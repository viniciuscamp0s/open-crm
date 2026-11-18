// Espera até a próxima tentativa de uma tarefa da fila que falhou: 1, 5, 15, 30, 60 minutos e depois 2 h.
// Um pouco de variação evita que muitas tarefas falhadas juntas voltem todas no mesmo segundo.

const MINUTOS = [1, 5, 15, 30, 60, 120];

export function esperaDaTentativa(tentativa: number, sorteio: number = Math.random()): number {
  const base = MINUTOS[Math.min(Math.max(tentativa, 1), MINUTOS.length) - 1] ?? 120;
  const variacao = 0.9 + 0.2 * Math.min(Math.max(sorteio, 0), 1);
  return Math.round(base * 60_000 * variacao);
}
