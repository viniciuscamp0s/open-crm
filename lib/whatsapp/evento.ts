import { normalizarTelefone } from "@/lib/telefone";

// Leitura de um evento de mensagem da Evolution API (messages.upsert). Puro: recebe o JSON e devolve a
// mensagem já no formato do CRM, ou o motivo da recusa. As regras que nunca mudam (docs/canais.md):
// - grupo (@g.us), lista de transmissão (@broadcast), status (status@broadcast) e canal (@newsletter)
//   são recusados: o CRM só conversa um a um;
// - contato @lid (identificador anônimo do WhatsApp) só ganha telefone quando o próprio evento traz o
//   número de verdade (remoteJidAlt ou senderPn). Sem isso, o contato fica sem telefone: o número do lid
//   nunca é tratado como telefone.

export type TipoConteudo = "texto" | "imagem" | "audio" | "video" | "documento" | "figurinha" | "outro";

export type MensagemRecebida = {
  idExterno: string;
  /** Enviada pelo próprio aparelho conectado (pela equipe no celular ou eco de um envio do CRM). */
  deMim: boolean;
  /** Endereço da conversa: "<dígitos>@s.whatsapp.net" ou "<dígitos>@lid". */
  jid: string;
  telefone: string | null;
  nome: string | null;
  tipo: TipoConteudo;
  texto: string | null;
};

export type MotivoRecusa = "grupo" | "transmissao" | "status" | "canal" | "formato" | "sem_id" | "protocolo";

export type Leitura = { ok: true; mensagem: MensagemRecebida } | { ok: false; motivo: MotivoRecusa };

const LIMITE_TEXTO = 8000;
const PESSOA = /^(\d{5,24})(?::\d+)?@s\.whatsapp\.net$/;
const LID = /^(\d{5,24})(?::\d+)?@lid$/;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

/** Recusa por tipo de endereço, ou null quando é conversa com uma pessoa. */
export function recusaDoEndereco(jid: string): MotivoRecusa | null {
  if (jid === "status@broadcast") return "status";
  if (jid.endsWith("@g.us")) return "grupo";
  if (jid.endsWith("@broadcast")) return "transmissao";
  if (jid.endsWith("@newsletter")) return "canal";
  if (!PESSOA.test(jid) && !LID.test(jid)) return "formato";
  return null;
}

/** Telefone de um jid de pessoa ("5511988887777@s.whatsapp.net"), já normalizado; lid devolve null. */
export function telefoneDoJid(jid: unknown): string | null {
  const m = typeof jid === "string" ? PESSOA.exec(jid) : null;
  return m?.[1] ? normalizarTelefone(`+${m[1]}`) : null;
}

/** Endereço sem o sufixo de aparelho (":12"), que é o mesmo contato. */
function jidLimpo(jid: string): string {
  const pessoa = PESSOA.exec(jid);
  if (pessoa) return `${pessoa[1]}@s.whatsapp.net`;
  const lid = LID.exec(jid);
  return lid ? `${lid[1]}@lid` : jid;
}

function conteudo(mensagem: Obj | null): { tipo: TipoConteudo; texto: string | null } | "protocolo" {
  if (!mensagem) return { tipo: "outro", texto: null };
  // Mensagem temporária e de visualização única chegam embrulhadas: o conteúdo está dentro.
  for (const embrulho of ["ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2", "documentWithCaptionMessage"]) {
    const dentro = obj(obj(mensagem[embrulho])?.message);
    if (dentro) return conteudo(dentro);
  }
  if (mensagem.protocolMessage || mensagem.reactionMessage || mensagem.pollUpdateMessage) return "protocolo";
  const texto = str(mensagem.conversation) ?? str(obj(mensagem.extendedTextMessage)?.text);
  if (texto) return { tipo: "texto", texto };
  const midias: [string, TipoConteudo][] = [
    ["imageMessage", "imagem"],
    ["videoMessage", "video"],
    ["audioMessage", "audio"],
    ["documentMessage", "documento"],
    ["stickerMessage", "figurinha"],
  ];
  for (const [chave, tipo] of midias) {
    const m = obj(mensagem[chave]);
    if (m) return { tipo, texto: str(m.caption) ?? (tipo === "documento" ? str(m.fileName) : null) };
  }
  return { tipo: "outro", texto: null };
}

export function lerMensagem(dado: unknown): Leitura {
  const data = obj(dado);
  const key = obj(data?.key);
  const remoto = str(key?.remoteJid);
  if (!data || !key || !remoto) return { ok: false, motivo: "formato" };
  const recusa = recusaDoEndereco(remoto);
  if (recusa) return { ok: false, motivo: recusa };
  const idExterno = str(key.id);
  if (!idExterno || idExterno.length > 200) return { ok: false, motivo: "sem_id" };
  const c = conteudo(obj(data.message));
  if (c === "protocolo") return { ok: false, motivo: "protocolo" };

  const jid = jidLimpo(remoto);
  const telefone = jid.endsWith("@lid")
    ? (telefoneDoJid(key.remoteJidAlt) ?? telefoneDoJid(key.senderPn) ?? telefoneDoJid(data.senderPn))
    : telefoneDoJid(jid);
  const deMim = key.fromMe === true;
  const nome = deMim ? null : (str(data.pushName)?.trim().slice(0, 120) ?? null);
  return {
    ok: true,
    mensagem: {
      idExterno,
      deMim,
      jid,
      telefone,
      nome: nome || null,
      tipo: c.tipo,
      texto: c.texto ? c.texto.slice(0, LIMITE_TEXTO) : null,
    },
  };
}

/** O evento de messages.upsert pode trazer uma mensagem ou uma lista delas. */
export function mensagensDoEvento(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  const o = obj(data);
  if (o && Array.isArray(o.messages)) return o.messages;
  return o ? [o] : [];
}

/** Nome do evento normalizado: "MESSAGES_UPSERT" e "messages.upsert" viram "messages.upsert". */
export function nomeDoEvento(evento: unknown): string {
  return typeof evento === "string" ? evento.toLowerCase().replace(/_/g, ".") : "";
}

/** Estado vindo de connection.update. */
export function estadoDaConexao(data: unknown): "conectado" | "conectando" | "desconectado" | null {
  const estado = str(obj(data)?.state);
  if (estado === "open") return "conectado";
  if (estado === "connecting") return "conectando";
  if (estado === "close") return "desconectado";
  return null;
}

/** Destino de envio que o CRM aceita: só pessoa (número ou lid). Grupo, status e canal nunca. */
export function destinoPermitido(jid: string): boolean {
  return recusaDoEndereco(jid) === null;
}

/** O que vai no campo "number" da Evolution: os dígitos para número, o jid inteiro para lid. */
export function destinoDeEnvio(jid: string): string {
  const pessoa = PESSOA.exec(jid);
  return pessoa?.[1] ?? jid;
}
