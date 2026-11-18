// Eventos de negócio do OPEN-CRM: o que dispara automação e o que sai nos webhooks. Lista fechada; nome
// estável (quem integra depende dele). Documentado em docs/automacoes.md e docs/api.md.

export const EVENTOS = [
  "contato.criado",
  "contato.etiquetado",
  "negocio.criado",
  "negocio.etapa_mudou",
  "negocio.ganho",
  "negocio.perdido",
  "negocio.parado",
  "mensagem.recebida",
  "tarefa.criada",
  "lead.recebido",
] as const;
export type TipoEventoPublico = (typeof EVENTOS)[number];

export const ROTULO_DO_EVENTO: Record<TipoEventoPublico, string> = {
  "contato.criado": "Contato criado",
  "contato.etiquetado": "Etiqueta adicionada ao contato",
  "negocio.criado": "Negócio criado",
  "negocio.etapa_mudou": "Negócio mudou de etapa",
  "negocio.ganho": "Negócio ganho",
  "negocio.perdido": "Negócio perdido",
  "negocio.parado": "Negócio parado há N dias",
  "mensagem.recebida": "Mensagem de WhatsApp recebida",
  "tarefa.criada": "Tarefa criada",
  "lead.recebido": "Lead chegou pelo link de entrada",
};

/** O que pode disparar uma automação (tarefa criada fica só para webhook: evita ruído). */
export const GATILHOS = EVENTOS.filter((e) => e !== "tarefa.criada");

export function ehEvento(valor: unknown): valor is TipoEventoPublico {
  return typeof valor === "string" && (EVENTOS as readonly string[]).includes(valor);
}

/** Tipo da linha do tempo → evento público (os que não estão aqui não saem para automação nem webhook). */
export const EVENTO_DA_LINHA_DO_TEMPO: Record<string, TipoEventoPublico> = {
  contato_criado: "contato.criado",
  etiqueta_adicionada: "contato.etiquetado",
  negocio_criado: "negocio.criado",
  etapa_mudou: "negocio.etapa_mudou",
  negocio_ganho: "negocio.ganho",
  negocio_perdido: "negocio.perdido",
  tarefa_criada: "tarefa.criada",
  lead_recebido: "lead.recebido",
};
