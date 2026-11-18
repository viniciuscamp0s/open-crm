import { normalizarBusca } from "@/lib/texto";

// Textos do follow-up: os padrões de quem acabou de instalar (editáveis na tela), a variável {nome} e o
// reconhecimento de quem pede para sair. Puro.

export type Passo = { esperaMin: number; texto: string };

export const LIMITES = {
  passos: 12,
  esperaMinMin: 5,
  esperaMaxMin: 30 * 24 * 60,
  texto: 1000,
  nutricao: 60,
} as const;

/** Espera entre a nutrição de uma semana e a da seguinte. */
export const ESPERA_NUTRICAO_MIN = 7 * 24 * 60;

export const PASSOS_PADRAO: Passo[] = [
  { esperaMin: 60, texto: "Oi, {nome}! Conseguiu ver minha última mensagem?" },
  { esperaMin: 24 * 60, texto: "{nome}, fico à disposição se quiser tirar alguma dúvida." },
  { esperaMin: 3 * 24 * 60, texto: "Oi, {nome}! Ainda faz sentido conversarmos sobre isso?" },
];

export const NUTRICAO_PADRAO: string[] = [
  "Oi, {nome}! Passando para lembrar que sigo por aqui se precisar de algo.",
  "{nome}, se algo mudou do seu lado e quiser retomar a conversa, é só responder esta mensagem.",
];

/** "Maria Souza" → "Maria". Nome que é só telefone (contato sem nome) vira vazio. */
export function primeiroNome(nome: string | null | undefined): string {
  const limpo = (nome ?? "").trim();
  if (!limpo || /^[+\d\s()-]+$/.test(limpo)) return "";
  return limpo.split(/\s+/)[0] ?? "";
}

/** Troca {nome} pelo primeiro nome e arruma a pontuação quando o nome está vazio ("Oi, !" → "Oi!"). */
export function aplicarVariaveis(texto: string, v: { nome: string | null | undefined }): string {
  const nome = primeiroNome(v.nome);
  let saida = texto.replace(/\{nome\}/gi, nome);
  if (!nome) {
    saida = saida
      .replace(/,\s*([!?.,])/g, "$1")
      .replace(/^\s*[,!.]\s*/, "")
      .replace(/\s{2,}/g, " ");
  }
  saida = saida.trim();
  return saida.charAt(0).toUpperCase() + saida.slice(1);
}

const COMANDOS_SAIR = new Set(["sair", "parar", "pare", "stop", "cancelar", "descadastrar", "remover", "sai"]);
const FRASES_SAIR = [
  "nao quero mais receber",
  "nao me mande mais",
  "nao mande mais",
  "pare de me mandar",
  "pare de mandar",
  "para de mandar",
  "para de me mandar",
  "me tire da lista",
  "me tira da lista",
  "me remova",
  "remova meu numero",
  "nao quero receber mensagens",
];

/** A pessoa pediu para não receber mais mensagens automáticas. Recusa comum ("não tenho interesse") não é sair. */
export function pediuParaSair(texto: string | null | undefined): boolean {
  if (!texto) return false;
  const t = normalizarBusca(texto)
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (COMANDOS_SAIR.has(t)) return true;
  return FRASES_SAIR.some((f) => t.includes(f));
}

/** Formulário da tela → passos válidos. Linha sem texto é ignorada; espera fora do limite é recusada. */
export function lerPassos(
  linhas: { espera: string; unidade: string; texto: string }[],
): { ok: true; passos: Passo[] } | { ok: false; linha: number } {
  const passos: Passo[] = [];
  const fator: Record<string, number> = { minutos: 1, horas: 60, dias: 24 * 60 };
  for (const [i, l] of linhas.entries()) {
    const texto = l.texto.trim();
    if (!texto) continue;
    const espera = Math.round(Number(l.espera.replace(",", ".")) * (fator[l.unidade] ?? NaN));
    if (
      !Number.isFinite(espera) ||
      espera < LIMITES.esperaMinMin ||
      espera > LIMITES.esperaMaxMin ||
      texto.length > LIMITES.texto
    )
      return { ok: false, linha: i + 1 };
    passos.push({ esperaMin: espera, texto });
  }
  if (passos.length > LIMITES.passos) return { ok: false, linha: LIMITES.passos + 1 };
  return { ok: true, passos };
}

/** Textos da nutrição: um por bloco, separados por uma linha com "---". */
export function lerNutricao(bruto: string): string[] {
  return bruto
    .split(/^\s*---\s*$/m)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, LIMITES.nutricao)
    .map((t) => t.slice(0, LIMITES.texto));
}

/** Espera em minutos → a melhor unidade para a tela. */
export function esperaParaTela(min: number): { espera: string; unidade: "minutos" | "horas" | "dias" } {
  if (min % (24 * 60) === 0) return { espera: String(min / (24 * 60)), unidade: "dias" };
  if (min % 60 === 0) return { espera: String(min / 60), unidade: "horas" };
  return { espera: String(min), unidade: "minutos" };
}
