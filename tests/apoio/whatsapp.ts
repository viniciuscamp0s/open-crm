import type { Db } from "@/server/db/index";
import type { ClienteWhatsapp } from "@/server/whatsapp/evolution";
import { hashDoSegredo } from "@/server/whatsapp/canal";

// Peças dos testes de WhatsApp, SDR e follow-up: canal conectado, cliente da Evolution falso (nada sai do
// processo) e o corpo do webhook como a Evolution manda.

export const SEGREDO = "segredo-de-teste-do-webhook-com-tamanho-bom";

export async function criarCanal(db: Db, workspaceId: string, instancia = "oc-teste01"): Promise<string> {
  await db
    .insertInto("canais_whatsapp")
    .values({ workspace_id: workspaceId, instancia, estado: "conectado", segredo_webhook_hash: hashDoSegredo(SEGREDO) })
    .execute();
  return instancia;
}

export type Enviada = { instancia: string; jid: string; texto: string };

export function whatsappFalso(): ClienteWhatsapp & { enviadas: Enviada[]; falhar: boolean; numeroExiste: boolean } {
  let n = 0;
  const falso = {
    enviadas: [] as Enviada[],
    falhar: false,
    numeroExiste: true,
    async criarInstancia() {},
    async definirWebhook() {},
    async conectar(_i: string, numero?: string) {
      return numero ? { qr: null, codigo: "ABCD-1234" } : { qr: "data:image/png;base64,AAAA", codigo: null };
    },
    async estado() {
      return "conectado" as const;
    },
    async numeroConectado() {
      return "5511900000000";
    },
    async desconectar() {},
    async conferirNumero(_instancia: string, numero: string) {
      return falso.numeroExiste ? `${numero}@s.whatsapp.net` : null;
    },
    async enviarTexto(instancia: string, jid: string, texto: string) {
      if (falso.falhar) throw new Error("evolution fora");
      falso.enviadas.push({ instancia, jid, texto });
      return { idExterno: `SAIDA${++n}` };
    },
  };
  return falso;
}

export function corpoMensagem(p: {
  id: string;
  jid: string;
  texto?: string;
  deMim?: boolean;
  nome?: string;
  alt?: string;
}): unknown {
  return {
    event: "messages.upsert",
    instance: "oc-teste01",
    data: {
      key: { remoteJid: p.jid, fromMe: p.deMim ?? false, id: p.id, ...(p.alt ? { remoteJidAlt: p.alt } : {}) },
      pushName: p.nome ?? "Maria Souza",
      message: { conversation: p.texto ?? "Oi, quero saber mais" },
    },
  };
}

export function pedidoWebhook(instancia: string, corpo: unknown, segredo: string | null = SEGREDO): Request {
  return new Request(`http://localhost/api/whatsapp/webhook/${instancia}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(segredo === null ? {} : { "x-open-crm-webhook": segredo }) },
    body: JSON.stringify(corpo),
  });
}
