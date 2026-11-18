import { z } from "zod";
import { paraCentavos } from "../dinheiro";
import { GATILHOS, type TipoEventoPublico } from "./eventos";
import { normalizarEtiqueta } from "./etiquetas";

// Regra pura das automações (docs/automacoes.md): formato de condição e ação, avaliação das condições
// contra os fatos do evento e a trava contra laço. Sem banco, sem relógio.

export const LIMITES_AUTOMACAO = { condicoes: 5, acoes: 5 } as const;

/** Uma automação disparada por outra, que dispara outra...: a partir daqui, para. */
export const PROFUNDIDADE_MAXIMA = 3;
/** A mesma automação no mesmo negócio ou contato, no máximo isto por hora (pega o laço lento). */
export const EXECUCOES_POR_HORA = 5;

export const CAMPOS_DE_CONDICAO = ["funil", "etapa", "origem", "etiqueta", "valor", "texto", "responsavel"] as const;
export type CampoCondicao = (typeof CAMPOS_DE_CONDICAO)[number];
export const OPERADORES = ["igual", "diferente", "contem", "nao_contem", "maior_que", "menor_que"] as const;

export const ROTULO_DO_CAMPO: Record<CampoCondicao, string> = {
  funil: "Funil",
  etapa: "Etapa",
  origem: "Origem do contato",
  etiqueta: "Etiqueta do contato",
  valor: "Valor do negócio (R$)",
  texto: "Texto da mensagem",
  responsavel: "Responsável",
};
export const ROTULO_DO_OPERADOR: Record<(typeof OPERADORES)[number], string> = {
  igual: "é",
  diferente: "não é",
  contem: "contém",
  nao_contem: "não contém",
  maior_que: "maior que",
  menor_que: "menor que",
};

const texto = (max: number) => z.string().trim().min(1).max(max);

export const esquemaCondicao = z.object({
  campo: z.enum(CAMPOS_DE_CONDICAO),
  operador: z.enum(OPERADORES),
  valor: z.string().trim().max(200),
});
export type Condicao = z.infer<typeof esquemaCondicao>;

export const esquemaAcao = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("mover_etapa"), etapaId: z.string().uuid() }),
  z.object({
    tipo: z.literal("criar_tarefa"),
    titulo: texto(200),
    prazoDias: z.coerce.number().int().min(0).max(365).default(0),
    // "do_negocio": o responsável do negócio do evento; "ninguem": sem responsável; ou o id de um membro.
    responsavel: z.string().trim().min(1).max(100).default("do_negocio"),
  }),
  z.object({ tipo: z.literal("atribuir"), userId: texto(100) }),
  z.object({
    tipo: z.literal("etiquetar"),
    etiqueta: z
      .string()
      .transform((v) => normalizarEtiqueta(v))
      .refine((v): v is string => v !== null),
  }),
  z.object({ tipo: z.literal("enviar_whatsapp"), texto: texto(1000) }),
  z.object({ tipo: z.literal("chamar_webhook"), webhookId: z.string().uuid() }),
]);
export type AcaoAutomacao = z.infer<typeof esquemaAcao>;
export type TipoAcao = AcaoAutomacao["tipo"];

export const ROTULO_DA_ACAO: Record<TipoAcao, string> = {
  mover_etapa: "Mover o negócio para a etapa",
  criar_tarefa: "Criar tarefa",
  atribuir: "Atribuir o negócio a",
  etiquetar: "Pôr etiqueta no contato",
  enviar_whatsapp: "Enviar WhatsApp ao contato",
  chamar_webhook: "Chamar webhook",
};

export const esquemaAutomacao = z
  .object({
    nome: texto(120),
    gatilho: z.enum(GATILHOS as [TipoEventoPublico, ...TipoEventoPublico[]]),
    diasParado: z.coerce.number().int().min(1).max(365).nullable().optional(),
    condicoes: z.array(esquemaCondicao).max(LIMITES_AUTOMACAO.condicoes).default([]),
    acoes: z.array(esquemaAcao).min(1).max(LIMITES_AUTOMACAO.acoes),
  })
  .transform((a) => ({ ...a, diasParado: a.gatilho === "negocio.parado" ? (a.diasParado ?? null) : null }))
  .refine((a) => a.gatilho !== "negocio.parado" || a.diasParado !== null, { path: ["diasParado"] });
export type DadosAutomacao = z.infer<typeof esquemaAutomacao>;

/** O que se sabe no momento do evento. Campo ausente = o evento não tem esse dado. */
export type Fatos = {
  funilId?: string | null;
  etapaId?: string | null;
  origem?: string | null;
  etiquetas?: string[];
  valorCentavos?: number | null;
  texto?: string | null;
  responsavelId?: string | null;
};

const semAcento = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

export function condicaoPassa(c: Condicao, f: Fatos): boolean {
  const comparaTexto = (atual: string | null | undefined) => {
    if (atual === undefined || atual === null) return false;
    const a = semAcento(atual);
    const v = semAcento(c.valor);
    switch (c.operador) {
      case "igual":
        return a === v;
      case "diferente":
        return a !== v;
      case "contem":
        return a.includes(v);
      case "nao_contem":
        return !a.includes(v);
      default:
        return false;
    }
  };
  switch (c.campo) {
    case "funil":
      return comparaTexto(f.funilId);
    case "etapa":
      return comparaTexto(f.etapaId);
    case "responsavel":
      return comparaTexto(f.responsavelId);
    case "origem":
    case "texto":
      return comparaTexto(c.campo === "origem" ? f.origem : f.texto);
    case "etiqueta": {
      if (!f.etiquetas) return false;
      const alvo = normalizarEtiqueta(c.valor);
      const tem = !!alvo && f.etiquetas.includes(alvo);
      if (c.operador === "igual" || c.operador === "contem") return tem;
      if (c.operador === "diferente" || c.operador === "nao_contem") return !tem;
      return false;
    }
    case "valor": {
      if (f.valorCentavos === undefined || f.valorCentavos === null) return false;
      const alvo = paraCentavos(c.valor);
      if (alvo === null) return false;
      if (c.operador === "maior_que") return f.valorCentavos > alvo;
      if (c.operador === "menor_que") return f.valorCentavos < alvo;
      if (c.operador === "igual") return f.valorCentavos === alvo;
      if (c.operador === "diferente") return f.valorCentavos !== alvo;
      return false;
    }
  }
}

/** Todas as condições têm de passar (E). Sem condição, passa. */
export function condicoesPassam(condicoes: Condicao[], f: Fatos): boolean {
  return condicoes.every((c) => condicaoPassa(c, f));
}

export type DecisaoTrava = { pode: true } | { pode: false; motivo: string };

/**
 * Trava contra laço. Três barreiras, cada uma pega um tipo de laço:
 * 1. a automação já está na cadeia que gerou o evento (A dispara B que dispara A);
 * 2. a cadeia já tem PROFUNDIDADE_MAXIMA automações (A → B → C → D...);
 * 3. a mesma automação já rodou EXECUCOES_POR_HORA vezes no mesmo alvo na última hora (laço lento,
 *    que passa pelo tempo: "parado" move, alguém volta, "parado" move de novo).
 */
export function decidirTrava(p: { automacaoId: string; cadeia: string[]; execucoesNaUltimaHora: number }): DecisaoTrava {
  if (p.cadeia.includes(p.automacaoId)) return { pode: false, motivo: "laco: a automacao ja esta na cadeia deste evento" };
  if (p.cadeia.length >= PROFUNDIDADE_MAXIMA)
    return { pode: false, motivo: `laco: cadeia de ${p.cadeia.length} automacoes seguidas` };
  if (p.execucoesNaUltimaHora >= EXECUCOES_POR_HORA)
    return { pode: false, motivo: `laco: ${p.execucoesNaUltimaHora} execucoes no mesmo alvo na ultima hora` };
  return { pode: true };
}
