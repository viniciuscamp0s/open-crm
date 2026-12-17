import type { EstadoMetaCadastro } from "@/server/db/tipos";

export const ABERTURA_PADRAO = [
  "Oi {primeiro_nome}, tudo bem? Aqui é {atendente}, da {empresa}.",
  "Recebi seu cadastro e vou te atender por aqui mesmo.",
  "Pra eu te ajudar do jeito certo, me conta: o que você quer resolver primeiro?",
];

const MARCADOR = /\{(primeiro_nome|atendente|empresa)\}/g;

export function montarAbertura(
  frases: string[],
  dados: { primeiroNome: string; atendente: string; empresa: string },
): string[] {
  return frases
    .map((frase) => {
      let texto = frase;
      if (!dados.primeiroNome) texto = texto.replace(/\s+\{primeiro_nome\}/g, () => "");
      if (!dados.atendente) texto = texto.replace(/\{atendente\},\s+da/g, () => "da");
      const valores = { primeiro_nome: dados.primeiroNome, atendente: dados.atendente, empresa: dados.empresa };
      return texto.replace(MARCADOR, (_, nome: keyof typeof valores) => valores[nome]).replace(/\s{2,}/g, " ").trim();
    })
    .filter(Boolean);
}

export function validarFrases(frases: unknown): frases is string[] {
  if (!Array.isArray(frases) || frases.length < 1 || frases.length > 3) return false;
  return frases.every((frase) => {
    if (typeof frase !== "string" || frase.length < 1 || frase.length > 600) return false;
    const marcadores = [...frase.matchAll(/\{[^}]*\}/g)].map((m) => m[0]);
    if (marcadores.some((m) => !["{primeiro_nome}", "{atendente}", "{empresa}"].includes(m))) return false;
    return new Set(marcadores).size === marcadores.length;
  });
}

type NaoAbrir = Exclude<EstadoMetaCadastro, "pendente" | "aberto" | "sem_whatsapp" | "erro"> | "sem_abertura";

export function decidirAbertura(p: {
  paginaLigada: boolean;
  abrir: boolean;
  freioEm: Date | null;
  ligadoDesde: Date | null;
  criadoEm: Date;
  agora: Date;
  whatsappConectado: boolean;
  saiu: boolean;
  humano: boolean;
  temMensagem: boolean;
  modoSdr: "teste" | "real";
  numerosTeste: string[];
  telefone: string | null;
}): { abrir: true } | { abrir: false; estado: NaoAbrir; motivo: string } {
  if (!p.paginaLigada || !p.abrir) return { abrir: false, estado: "sem_abertura", motivo: "abertura_desligada" };
  if (p.freioEm) return { abrir: false, estado: "freio", motivo: "freio_ativo" };
  if ((p.ligadoDesde && p.criadoEm < p.ligadoDesde) || p.agora.getTime() - p.criadoEm.getTime() > 6 * 60 * 60_000)
    return { abrir: false, estado: "atrasado", motivo: "fora_da_janela" };
  if (!p.whatsappConectado)
    return { abrir: false, estado: "sem_abertura", motivo: "whatsapp_desconectado" };
  if (p.saiu || p.humano || p.temMensagem)
    return { abrir: false, estado: "ja_em_conversa", motivo: "conversa_existente" };
  if (p.modoSdr === "teste" && !(p.telefone && p.numerosTeste.includes(p.telefone)))
    return { abrir: false, estado: "fora_do_teste", motivo: "numero_fora_do_teste" };
  return { abrir: true };
}

export function proximaVaga(p: {
  tentativas: Date[];
  naoAntesDe: Date;
  agora: Date;
  intervaloMs?: () => number;
}): Date | null {
  const agora = p.agora.getTime();
  const ultimas24h = p.tentativas.map((d) => d.getTime()).filter((t) => t > agora - 24 * 60 * 60_000).sort((a, b) => a - b);
  const ultimaHora = ultimas24h.filter((t) => t > agora - 60 * 60_000);
  const intervalo = Math.min(60_000, Math.max(20_000, p.intervaloMs?.() ?? 20_000));
  let vaga = Math.max(agora, p.naoAntesDe.getTime(), (ultimas24h.at(-1) ?? agora - intervalo) + intervalo);
  if (ultimaHora.length >= 10) vaga = Math.max(vaga, (ultimaHora.at(-10) ?? agora) + 60 * 60_000);
  if (ultimas24h.length >= 60) vaga = Math.max(vaga, (ultimas24h.at(-60) ?? agora) + 24 * 60 * 60_000);
  return vaga <= agora ? null : new Date(vaga);
}
