import { normalizarBusca } from "@/lib/texto";

// Recusa explícita por palavras, sem IA (docs/sdr.md, "Inteligência de vendas"). Puro.
// Quem recusou de forma explícita para de receber o SDR e o follow-up na hora, sem gastar IA.
// Três cuidados que vieram de erro real em agentes de produção:
// 1. Preço, dúvida e curiosidade nunca são recusa ("de onde tirou meu número? quanto custa?" é interesse).
// 2. O "não" curto no meio da conversa costuma responder a uma pergunta ("não, é a primeira vez"): não é recusa.
// 3. Na dúvida, deixa passar. O SDR e a equipe ainda veem a conversa; encerrar por engano é pior.

export type MotivoDaRecusa = "sem_interesse" | "nao_reconhece_o_contato";

const NUNCA_RECUSA = [
  /\bquant[oa]s?\b/u, /\bvalor/u, /\bprec[oi]/u, /\bcust[ao]/u, /\binvestimento\b/u,
  /\bcomo\s+(?:funciona|e|seria|assim|faz|faco)\b/u, /\bo\s+que\s+(?:e|seria|voces?|vcs?)\b/u,
  /\bexplic/u, /\binformac/u, /\bdetalhe/u, /\bsaber\s+mais\b/u, /\bconhecer\b/u, /\blink\b/u,
  /\bduvida/u, /\bhorario/u, /\bquando\b/u, /\bonde\b/u, /\bqual\b/u,
  /\bpode\s+(?:me\s+)?(?:mandar|enviar|falar|explicar|contar)\b/u,
  /(?<!\bnao\s)\b(?:tenho|tem|temos)\s+interesse\b/u,
];

const SEM_INTERESSE = [/\bnao\s+(?:tenho|temos|tenho\s+mais)\s+interesse\b/u, /\bsem\s+interesse\b/u, /\bnao\s+me\s+interess/u];

const NAO_RECONHECE = [
  /\bquem\s+(?:te|lhe|vos|voce|vc)?\s*(?:deu|passou)\s+(?:o\s+)?meu\s+(?:numero|contato|telefone|whats)/u,
  /\bde\s+onde\s+(?:voce|vc|voces|vcs)?\s*(?:tirou|pegou|conseguiu)\s+(?:o\s+)?meu\s+(?:numero|contato|telefone)/u,
  /\bcomo\s+(?:voce|vc|voces|vcs)\s+(?:conseguiu|conseguiram|pegou|pegaram)\s+(?:o\s+)?meu\s+(?:numero|contato)/u,
  /\bnao\s+me\s+cadastrei\b/u,
  /\bnao\s+(?:fiz|preenchi)\s+(?:nenhum\s+)?cadastro\b/u,
  /\bnao\s+(?:te|lhe|vos)\s+conheco\b/u,
];

/** Mensagem de texto do contato → recusa explícita ou nada. Pedido de saída é de `pediuParaSair` (lib/follow-up). */
export function recusaExplicita(texto: string | null | undefined): MotivoDaRecusa | null {
  if (!texto) return null;
  const limpo = normalizarBusca(texto);
  if (!limpo) return null;
  const reconhece = NAO_RECONHECE.find((p) => p.test(limpo));
  if (reconhece) {
    const resto = limpo.replace(reconhece, " ");
    return NUNCA_RECUSA.some((p) => p.test(resto)) ? null : "nao_reconhece_o_contato";
  }
  if (NUNCA_RECUSA.some((p) => p.test(limpo))) return null;
  return SEM_INTERESSE.some((p) => p.test(limpo)) ? "sem_interesse" : null;
}
