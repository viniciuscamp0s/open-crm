import { PERGUNTA_DO_PRAZO, perguntouPrazo } from "@/lib/sdr/prazo";
import type { Turno } from "@/lib/sdr/prompt";
import { normalizarBusca } from "@/lib/texto";

// As perguntas antes de encaminhar (docs/sdr.md): as que a empresa escreveu, uma por mensagem, depois o prazo.
// Cadastro preenchido não qualifica, e quem não disse nada não vai à equipe como qualificado. Puro.

export const LIMITE_PERGUNTAS = 8;
export const LIMITE_PERGUNTA_CARACTERES = 300;

/** Depois de todas as perguntas sem nenhuma resposta útil: uma vez só. */
export const RESERVA_SEM_DADO =
  "Sem problema. Pra equipe te passar algo que faça sentido, preciso de pelo menos um desses detalhes. O que você souber já ajuda.";

const simples = (texto: string) => normalizarBusca(texto).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const contem = (fala: string, pergunta: string) => simples(fala).includes(simples(pergunta));

const NAO_DISSE = /^(?:(?:ainda )?nao (?:sei|sabemos|sabe)\b.*|sei la|n a)$/u;

/** "Não sei" e uma pergunta de volta não são dado. */
export function respostaComDado(texto: string): boolean {
  const limpo = simples(texto);
  return limpo !== "" && !NAO_DISSE.test(limpo) && !texto.trim().endsWith("?");
}

/** A fala é uma das perguntas que podem ficar sem resposta e acionar a saída por silêncio? */
export function ehPerguntaAntesDeEncaminhar(fala: string, perguntas: readonly string[]): boolean {
  return perguntouPrazo(fala) || perguntas.some((p) => contem(fala, p));
}

export type Situacao = {
  perguntas: readonly string[];
  turnos: readonly Turno[];
  /** Números (a partir de 1) das perguntas que o contato já respondeu na conversa, segundo a IA. */
  respondidas: readonly number[];
  /** O prazo que a IA informou, se o contato disse. */
  prazo?: string | undefined;
};

/** O contato disse algo que ajude a proposta? O cadastro não conta, só a conversa. */
export function temDado({ perguntas, turnos, respondidas, prazo }: Situacao): boolean {
  if (respondidas.some((n) => n >= 1 && n <= perguntas.length)) return true;
  if (prazo && respostaComDado(prazo)) return true;
  return turnos.some((t, i) => {
    const antes = turnos[i - 1];
    if (t.papel !== "contato" || antes?.papel !== "atendente") return false;
    return ehPerguntaAntesDeEncaminhar(antes.texto, perguntas) && t.texto.split("\n").some(respostaComDado);
  });
}

export type Pendencia = { tipo: "pergunta"; texto: string } | { tipo: "sem_dado" } | null;

/**
 * O que falta antes de um encaminhamento qualificado: a próxima pergunta; `sem_dado` quando tudo já foi
 * perguntado, a reserva também, e o contato não disse nada; ou null quando pode ir à equipe.
 */
export function pendencia(s: Situacao): Pendencia {
  const nossas = s.turnos.filter((t) => t.papel === "atendente");
  const perguntar = (texto: string): Pendencia => ({ tipo: "pergunta", texto });
  const falta = s.perguntas.find((p, i) => !s.respondidas.includes(i + 1) && !nossas.some((t) => contem(t.texto, p)));
  if (falta) return perguntar(falta);
  if (!s.prazo && !nossas.some((t) => perguntouPrazo(t.texto))) return perguntar(PERGUNTA_DO_PRAZO);
  // Sem perguntas da empresa não há o que exigir: vale só a pergunta do prazo.
  if (!s.perguntas.length || temDado(s)) return null;
  return nossas.some((t) => contem(t.texto, RESERVA_SEM_DADO)) ? { tipo: "sem_dado" } : perguntar(RESERVA_SEM_DADO);
}
