// Etiquetas do contato: minúsculas, sem espaço nas pontas, até 40 caracteres, no máximo 30 por contato.

export const MAX_ETIQUETAS = 30;

export function normalizarEtiqueta(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const e = valor.trim().toLowerCase().replace(/\s+/g, " ");
  return e.length >= 1 && e.length <= 40 && !/[,;]/.test(e) ? e : null;
}

/** "cliente vip, indicação; quente" → ["cliente vip", "indicação", "quente"] (sem repetição, válidas). */
export function lerEtiquetas(bruto: string | string[] | null | undefined): string[] {
  const partes = Array.isArray(bruto) ? bruto : (bruto ?? "").split(/[,;\n]/);
  const saida: string[] = [];
  for (const p of partes) {
    const e = normalizarEtiqueta(p);
    if (e && !saida.includes(e)) saida.push(e);
  }
  return saida.slice(0, MAX_ETIQUETAS);
}

/** Etiquetas que estão em `nova` e não estavam em `antiga` (cada uma vira um evento contato.etiquetado). */
export function etiquetasNovas(antiga: string[], nova: string[]): string[] {
  return nova.filter((e) => !antiga.includes(e));
}
