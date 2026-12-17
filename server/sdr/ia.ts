import "server-only";
import type { Turno } from "@/lib/sdr/prompt";
import type { ProvedorIA } from "@/server/db/tipos";
import { conversarAnthropic } from "./anthropic";
import { conversarGroq, conversarOpenAI } from "./openai";

// Interface única com o provedor de IA do SDR (docs/sdr.md). O motor não sabe qual provedor está por
// trás: cada um roda o próprio laço de ferramentas e devolve o texto final e os tokens gastos.

export type Ferramenta = {
  nome: string;
  descricao: string;
  /** JSON Schema do objeto de entrada (additionalProperties: false). */
  parametros: Record<string, unknown>;
  executar: (entrada: Record<string, unknown>) => Promise<string>;
};

export type PedidoIA = {
  modelo: string;
  chave: string;
  /** Parte que muda pouco (regras, prompt da empresa, base): vai para o cache do provedor. */
  sistemaFixo: string;
  /** Parte que muda a cada conversa (dados do contato, correção da conferência). */
  sistemaVariavel: string;
  turnos: Turno[];
  ferramentas: Ferramenta[];
};

export type RespostaIA = {
  texto: string | null;
  tokensEntrada: number;
  tokensSaida: number;
  chamadas: number;
  /** O provedor recusou responder (filtro de segurança): a conversa vai para uma pessoa. */
  recusou: boolean;
};

export const MAX_RODADAS = 5;
export const MAX_TOKENS_RESPOSTA = 2048;
export const TEMPO_LIMITE_MS = 60_000;

/** Modelo padrão de cada provedor (editável na tela). */
export const MODELO_PADRAO: Record<ProvedorIA, string> = {
  anthropic: "claude-opus-5-5",
  openai: "gpt-5.4-mini",
  groq: "llama-3.3-70b-versatile",
};

/** Erro do provedor que vale a pena tentar de novo pela fila (limite, instabilidade). */
export class ErroDoProvedor extends Error {
  override name = "ErroDoProvedor";
  constructor(
    readonly status: number | null,
    readonly repetivel: boolean,
  ) {
    super(`provedor_${status ?? "sem_resposta"}`);
  }
}

export type Conversar = (p: PedidoIA) => Promise<RespostaIA>;

type GlobalComIA = typeof globalThis & { __openCrmIA?: Conversar | null };

/** Os testes trocam o provedor por um falso: nenhuma chamada paga sai do processo. */
export function definirIAParaTestes(falso: Conversar | null): void {
  (globalThis as GlobalComIA).__openCrmIA = falso;
}

export function conversar(provedor: ProvedorIA, p: PedidoIA): Promise<RespostaIA> {
  const falso = (globalThis as GlobalComIA).__openCrmIA;
  if (falso) return falso(p);
  if (provedor === "groq") return conversarGroq(p);
  return provedor === "openai" ? conversarOpenAI(p) : conversarAnthropic(p);
}
