import { normalizarBusca } from "@/lib/texto";

// Conferência de estilo da resposta do SDR (docs/sdr.md, "Inteligência de vendas"). Puro.
// Tudo o que o modelo "não pode fazer" e só estava escrito no prompt, ele fez um dia em produção.
// Por isso o que é proibido tem trava em código: a pontuação de robô se limpa sozinha; desculpa, bordão de
// disponibilidade, tamanho e "responder pelo contato" voltam para a IA como correção.

export const MAX_PARAGRAFOS = 4;
export const MAX_CARACTERES_DO_PARAGRAFO = 300;
export const FRASES_PROIBIDAS = ["sem pressa", "fico a disposicao", "quando puder", "quando quiser"];

/** Pontuação que denuncia texto de máquina, trocada sem gastar outra chamada: travessão, ponto e vírgula, reticências. */
export function limparPontuacao(texto: string): string {
  return texto
    .replace(/[ \t]*(?:[—–;]|…|\.{3,})[ \t]*(?=\n|$)/g, ".")
    .replace(/[ \t]*(?:[—–;]|…|\.{3,})[ \t]*/g, ", ")
    .replace(/,\s*([.!?,])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function paraComparar(texto: string): string {
  return normalizarBusca(texto).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** A última pergunta do nosso lado no histórico (a frase com "?" da última fala nossa), ou null. */
export function ultimaPerguntaNossa(turnos: { papel: "contato" | "atendente"; texto: string }[]): string | null {
  const nossa = turnos.findLast((t) => t.papel === "atendente");
  if (!nossa) return null;
  const perguntas = nossa.texto.match(/[^.!?\n]*\?/g);
  return perguntas?.at(-1)?.trim() || null;
}

/**
 * O modelo respondeu à pergunta do NOSSO lado como se fosse o contato ("Ajuda sim." depois de "isso já ajuda?").
 * Pega trecho curto (2 a 4 palavras) feito de sim/não mais palavras ecoadas da pergunta. "Sim" sozinho passa.
 */
export function respondeANossaPergunta(trecho: string, pergunta: string): boolean {
  const palavras = paraComparar(trecho).split(" ").filter(Boolean);
  if (palavras.length < 2 || palavras.length > 4) return false;
  const simOuNao = (p: string) => p === "sim" || p === "nao";
  if (!simOuNao(palavras[0] ?? "") && !simOuNao(palavras.at(-1) ?? "")) return false;
  const daPergunta = new Set(paraComparar(pergunta).split(" "));
  const ecoadas = palavras.filter((p) => !simOuNao(p));
  return ecoadas.length > 0 && ecoadas.every((p) => daPergunta.has(p));
}

/** Erros de estilo em português, prontos para voltar à IA como correção. Vazio = pode sair. */
export function conferirEstilo(resposta: string, perguntaNossa: string | null): string[] {
  const erros: string[] = [];
  const paragrafos = resposta.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  if (paragrafos.length > MAX_PARAGRAFOS) erros.push(`a resposta tem ${paragrafos.length} parágrafos, o máximo é ${MAX_PARAGRAFOS}`);
  if (paragrafos.some((p) => p.length > MAX_CARACTERES_DO_PARAGRAFO)) {
    erros.push(`há parágrafo com mais de ${MAX_CARACTERES_DO_PARAGRAFO} caracteres`);
  }
  const normal = normalizarBusca(resposta);
  if (/desculp/.test(normal)) erros.push("a resposta pede desculpa");
  for (const frase of FRASES_PROIBIDAS) if (normal.includes(frase)) erros.push(`a resposta usa a expressão proibida "${frase}"`);
  if (perguntaNossa) {
    const trechos = resposta.split(/(?<=[.!?])\s+|\n+/).filter(Boolean);
    if (trechos.some((t) => respondeANossaPergunta(t, perguntaNossa))) {
      erros.push("a resposta responde à pergunta do nosso lado como se fosse o contato, e quem responde é o contato");
    }
  }
  return erros;
}
