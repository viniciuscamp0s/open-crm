import type { Faixa } from "@/lib/follow-up/janela";
import { normalizarBusca } from "@/lib/texto";

// A última pergunta antes de encaminhar um contato qualificado: quando pretende começar (docs/sdr.md). Puro.

export const PERGUNTA_DO_PRAZO = "Pra finalizar, quando você pretende começar?";

export const ESPERA_DO_PRAZO_MS = 2 * 60 * 60_000;
export const VALIDADE_DO_PRAZO_MS = 48 * 60 * 60_000;

/** Quando o silêncio pode virar encaminhamento: segunda a sábado das 08h às 20h, nunca domingo. */
const DIA: Faixa = { inicioMin: 8 * 60, fimMin: 20 * 60 };
export const JANELA_DO_PRAZO: Record<number, Faixa | null> = { 0: null, 1: DIA, 2: DIA, 3: DIA, 4: DIA, 5: DIA, 6: DIA };

// Aceita paráfrase da pergunta: a IA nem sempre repete a frase ao pé da letra, e perguntar duas vezes é pior.
const PERGUNTA =
  /\bquando\b[^?.!]*\b(?:pretende|quer|pensa|planeja)[^?.!]*\b(?:comecar|fechar|contratar|comprar|instalar|iniciar)\b/u;

export function perguntouPrazo(texto: string): boolean {
  return PERGUNTA.test(normalizarBusca(texto));
}
