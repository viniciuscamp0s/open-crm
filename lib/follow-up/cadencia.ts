import { proximoHorarioPermitido } from "./janela";
import { ESPERA_NUTRICAO_MIN, type Passo } from "./textos";

// Caminho de uma conversa no follow-up (docs/follow-up.md). Puro: recebe o estado, a configuração, o
// relógio e o fuso, e devolve o próximo estado.
//
//   nossa mensagem (SDR ou pessoa) ──► cadência: passo 0, 1, ... (cada um espera o seu tempo)
//   último passo enviado ──► nutrição: uma mensagem por semana, em rodízio, sem fim
//   o contato responde, pede para sair, entra atendimento humano ou o negócio fecha ──► parado

export type Fase = "cadencia" | "nutricao" | "parado";
export type EstadoFollowUp = { fase: Fase; passo: number; nutricaoIndice: number };
export type ConfigFollowUp = { passos: Passo[]; nutricaoLigada: boolean; nutricao: string[] };
export type Proximo = EstadoFollowUp & { proximoEm: Date | null; motivo: string | null };

const minutos = (m: number) => m * 60_000;

function agendar(agora: Date, esperaMin: number, fuso: string): Date {
  return proximoHorarioPermitido(new Date(agora.getTime() + minutos(esperaMin)), fuso);
}

function nutricaoOuFim(c: ConfigFollowUp, indice: number, agora: Date, fuso: string): Proximo {
  if (c.nutricaoLigada && c.nutricao.length > 0) {
    return {
      fase: "nutricao",
      passo: 0,
      nutricaoIndice: indice,
      proximoEm: agendar(agora, ESPERA_NUTRICAO_MIN, fuso),
      motivo: null,
    };
  }
  return { fase: "parado", passo: 0, nutricaoIndice: indice, proximoEm: null, motivo: "fim" };
}

/** Começo (ou recomeço) depois de uma mensagem nossa. */
export function inicio(c: ConfigFollowUp, agora: Date, fuso: string, nutricaoIndice = 0): Proximo {
  const primeiro = c.passos[0];
  if (primeiro) {
    return {
      fase: "cadencia",
      passo: 0,
      nutricaoIndice,
      proximoEm: agendar(agora, primeiro.esperaMin, fuso),
      motivo: null,
    };
  }
  return nutricaoOuFim(c, nutricaoIndice, agora, fuso);
}

/** Texto do toque atual, ou null quando a configuração mudou e ele não existe mais. */
export function textoDoToque(e: EstadoFollowUp, c: ConfigFollowUp): string | null {
  if (e.fase === "cadencia") return c.passos[e.passo]?.texto ?? null;
  if (e.fase === "nutricao" && c.nutricaoLigada && c.nutricao.length > 0) {
    return c.nutricao[e.nutricaoIndice % c.nutricao.length] ?? null;
  }
  return null;
}

/** Estado depois de enviar o toque atual. */
export function depoisDoToque(e: EstadoFollowUp, c: ConfigFollowUp, agora: Date, fuso: string): Proximo {
  if (e.fase === "cadencia") {
    const seguinte = c.passos[e.passo + 1];
    if (seguinte) {
      return {
        fase: "cadencia",
        passo: e.passo + 1,
        nutricaoIndice: e.nutricaoIndice,
        proximoEm: agendar(agora, seguinte.esperaMin, fuso),
        motivo: null,
      };
    }
    return nutricaoOuFim(c, e.nutricaoIndice, agora, fuso);
  }
  if (e.fase === "nutricao") return nutricaoOuFim(c, e.nutricaoIndice + 1, agora, fuso);
  return { ...e, proximoEm: null, motivo: "parado" };
}

export type SituacaoDaConversa = {
  saiu: boolean;
  humano: boolean;
  negocioFechado: boolean;
  /** Modo teste: só o número de teste recebe. */
  foraDoTeste: boolean;
  ligado: boolean;
};

/** Por que o toque não deve sair (a conversa para), ou null quando pode sair. */
export function motivoParaParar(s: SituacaoDaConversa): string | null {
  if (!s.ligado) return "desligado";
  if (s.saiu) return "pediu_sair";
  if (s.humano) return "humano";
  if (s.negocioFechado) return "negocio_fechado";
  if (s.foraDoTeste) return "modo_teste";
  return null;
}
