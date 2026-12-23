// Texto para busca: minúsculas, sem acento e com espaços simples. "  JOÃO  da Silva" → "joao da silva".
export function normalizarBusca(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Escapa %, _ e \ para usar o termo dentro de um LIKE sem que vire coringa. */
export function escaparLike(termo: string): string {
  return termo.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function textoOuNulo(valor: unknown, maximo = 5000): string | null {
  if (typeof valor !== "string") return null;
  const limpo = valor.trim();
  return limpo ? limpo.slice(0, maximo) : null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** E-mail em minúsculas, ou null se vazio. `undefined` quando o texto não é um e-mail. */
export function normalizarEmail(valor: string): string | null | undefined {
  const limpo = valor.trim().toLowerCase();
  if (!limpo) return null;
  return EMAIL.test(limpo) && limpo.length <= 254 ? limpo : undefined;
}

/** Padrão LIKE para nome: "joao silva" também acha "João da Silva". Curingas digitados viram texto. */
export function padraoDeNome(termo: string): string {
  return `%${normalizarBusca(termo).split(" ").map(escaparLike).join("%")}%`;
}
