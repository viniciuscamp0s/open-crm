// Troca por "[redigido]" o valor de todo campo cujo nome parece segredo, em qualquer profundidade.
// Usado pelo log (server/log.ts). Puro: testável sem nada em volta.

const NOME_DE_SEGREDO = /senha|password|secret|segredo|token|chave|authorization|cookie|api[_-]?key/i;
const PROFUNDIDADE_MAXIMA = 6;

export function redigir(valor: Record<string, unknown>): Record<string, unknown> {
  return redigirValor(valor, 0) as Record<string, unknown>;
}

function redigirValor(valor: unknown, profundidade: number): unknown {
  if (profundidade > PROFUNDIDADE_MAXIMA) return "[profundo]";
  if (Array.isArray(valor)) return valor.map((item) => redigirValor(item, profundidade + 1));
  if (valor && typeof valor === "object" && !(valor instanceof Date)) {
    const saida: Record<string, unknown> = {};
    for (const [chave, item] of Object.entries(valor)) {
      saida[chave] = NOME_DE_SEGREDO.test(chave) ? "[redigido]" : redigirValor(item, profundidade + 1);
    }
    return saida;
  }
  return valor;
}
