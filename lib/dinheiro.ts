// Dinheiro em centavos inteiros (nunca float). Entrada aceita "1.234,56", "1234,56", "1234.56", "R$ 10".

export const CENTAVOS_MAXIMOS = 99_999_999_999_999;

export function paraCentavos(entrada: string | number): number | null {
  if (typeof entrada === "number") {
    return Number.isFinite(entrada) && entrada >= 0 ? Math.round(entrada * 100) : null;
  }
  let texto = entrada.replace(/R\$|\s/gi, "");
  if (!texto) return null;
  if (!/^\d[\d.,]*$/.test(texto)) return null;
  const ultimaVirgula = texto.lastIndexOf(",");
  const ultimoPonto = texto.lastIndexOf(".");
  // O último separador seguido de 1 ou 2 dígitos no fim é o decimal; os outros são de milhar.
  const posicao = Math.max(ultimaVirgula, ultimoPonto);
  if (posicao >= 0 && texto.length - posicao - 1 <= 2) {
    const inteiro = texto.slice(0, posicao).replace(/[.,]/g, "");
    const fracao = texto.slice(posicao + 1).padEnd(2, "0");
    texto = `${inteiro || "0"}.${fracao}`;
  } else {
    texto = texto.replace(/[.,]/g, "");
  }
  const valor = Math.round(Number(texto) * 100);
  return Number.isFinite(valor) && valor <= CENTAVOS_MAXIMOS ? valor : null;
}

const FORMATO = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatarReais(centavos: number | null | undefined): string {
  return FORMATO.format((centavos ?? 0) / 100);
}

/** Para preencher um campo de formulário: 123456 → "1234,56". */
export function centavosParaCampo(centavos: number | null | undefined): string {
  if (centavos === null || centavos === undefined) return "";
  return (centavos / 100).toFixed(2).replace(".", ",");
}
