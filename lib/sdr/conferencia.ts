// Conferência da resposta do SDR antes de sair (docs/sdr.md): todo preço e todo link da resposta precisa
// estar escrito nas fontes da empresa (prompt e base de conhecimento). IA que inventa valor ou endereço
// é o erro mais caro de um SDR; aqui ele é barrado por código, não por pedido no prompt. Puro.

export type Conferencia = { ok: true } | { ok: false; violacoes: string[] };

// R$ 1.234,56 · R$1234 · R$ 99,90 · 1.500 reais · 300,00 reais
const PRECO_RS = /R\$\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/gi;
const PRECO_REAIS = /\b(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s*reais\b/gi;
const URL = /\b(?:https?:\/\/|www\.)[^\s<>"'()]+/gi;
const DOMINIO =
  /(?<![@\w.-])(?:[a-z0-9-]+\.)+(?:com\.br|net\.br|org\.br|com|net|org|io|app|site|online|store|shop|link|me|co|br)(?:\/[^\s<>"'()]*)?(?![\w@-])/gi;

function centavos(inteiro: string, fracao: string | undefined): number {
  const reais = Number(inteiro.replace(/\./g, ""));
  const cent = fracao ? Number(fracao.padEnd(2, "0")) : 0;
  return reais * 100 + cent;
}

export function precosDoTexto(texto: string): number[] {
  const achados = new Set<number>();
  for (const re of [PRECO_RS, PRECO_REAIS]) {
    for (const m of texto.matchAll(re)) achados.add(centavos(m[1] ?? "0", m[2]));
  }
  return [...achados];
}

function normalizarLink(link: string): string {
  return link
    .replace(/[.,;:!?]+$/, "")
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "")
    .replace(/^[^/]+/, (host) => host.toLowerCase());
}

export function linksDoTexto(texto: string): string[] {
  const achados = new Set<string>();
  for (const m of texto.matchAll(URL)) achados.add(normalizarLink(m[0]));
  const semUrls = texto.replace(URL, " ");
  for (const m of semUrls.matchAll(DOMINIO)) achados.add(normalizarLink(m[0]));
  return [...achados].filter(Boolean);
}

export function conferirResposta(resposta: string, fontes: string): Conferencia {
  const precosPermitidos = new Set(precosDoTexto(fontes));
  const linksPermitidos = new Set(linksDoTexto(fontes));
  const violacoes: string[] = [];
  for (const p of precosDoTexto(resposta)) {
    if (!precosPermitidos.has(p)) violacoes.push(`preço R$ ${(p / 100).toFixed(2).replace(".", ",")}`);
  }
  for (const l of linksDoTexto(resposta)) {
    if (!linksPermitidos.has(l)) violacoes.push(`link ${l}`);
  }
  return violacoes.length ? { ok: false, violacoes } : { ok: true };
}
