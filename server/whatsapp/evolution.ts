import "server-only";
import { destinoDeEnvio, destinoPermitido } from "@/lib/whatsapp/evento";
import { log } from "@/server/log";

// Cliente da Evolution API (WhatsApp não oficial, docs/canais.md). Único arquivo que fala com ela.
// Configuração da instalação inteira: EVOLUTION_URL + EVOLUTION_API_KEY. Cada espaço tem a sua instância.
// Toda chamada tem tempo limite e teto de resposta; o erro vira EvolutionErro com o status, e o log leva
// o caminho, nunca a chave.

export const CABECALHO_WEBHOOK = "x-open-crm-webhook";
const TEMPO_LIMITE_MS = 15_000;
const TETO_RESPOSTA = 2 * 1024 * 1024;
export const EVENTOS_DO_WEBHOOK = ["MESSAGES_UPSERT", "CONNECTION_UPDATE"];

export class EvolutionErro extends Error {
  override name = "EvolutionErro";
  constructor(
    readonly motivo: "nao_configurado" | "recusado" | "indisponivel" | "destino",
    readonly status?: number,
  ) {
    super(`evolution_${motivo}${status ? `_${status}` : ""}`);
  }
}

export type EstadoEvolution = "conectado" | "conectando" | "desconectado";

export interface ClienteWhatsapp {
  criarInstancia(instancia: string, webhook: { url: string; segredo: string }): Promise<void>;
  definirWebhook(instancia: string, webhook: { url: string; segredo: string }): Promise<void>;
  /** Com numero, pede código de pareamento (para quem só tem o celular); sem, devolve o QR. */
  conectar(instancia: string, numero?: string): Promise<{ qr: string | null; codigo: string | null }>;
  estado(instancia: string): Promise<EstadoEvolution>;
  numeroConectado(instancia: string): Promise<string | null>;
  desconectar(instancia: string): Promise<void>;
  conferirNumero(instancia: string, numero: string): Promise<string | null>;
  enviarTexto(instancia: string, jid: string, texto: string): Promise<{ idExterno: string }>;
}

type Config = { url: string; chave: string; fetch: typeof fetch };

function configuracao(): Omit<Config, "fetch"> | null {
  const url = process.env.EVOLUTION_URL?.replace(/\/+$/, "");
  const chave = process.env.EVOLUTION_API_KEY;
  return url && chave ? { url, chave } : null;
}

export function whatsappConfigurado(): boolean {
  return configuracao() !== null || substituto() !== null;
}

async function lerJson(resposta: Response): Promise<unknown> {
  const declarado = Number(resposta.headers.get("content-length"));
  if (declarado > TETO_RESPOSTA) throw new EvolutionErro("indisponivel", resposta.status);
  const texto = await resposta.text();
  if (texto.length > TETO_RESPOSTA) throw new EvolutionErro("indisponivel", resposta.status);
  if (!texto) return null;
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

export function criarClienteEvolution(c: Config): ClienteWhatsapp {
  async function chamar(metodo: string, caminho: string, corpo?: unknown): Promise<unknown> {
    let resposta: Response;
    try {
      resposta = await c.fetch(`${c.url}${caminho}`, {
        method: metodo,
        headers: { "Content-Type": "application/json", apikey: c.chave },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        cache: "no-store",
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
    } catch (erro) {
      log.aviso("whatsapp", "evolution_falhou", { caminho: caminho.split("?")[0], motivo: String(erro) });
      throw new EvolutionErro("indisponivel");
    }
    const dado = await lerJson(resposta);
    if (!resposta.ok) {
      log.aviso("whatsapp", "evolution_falhou", { caminho: caminho.split("?")[0], status: resposta.status });
      throw new EvolutionErro(resposta.status >= 500 ? "indisponivel" : "recusado", resposta.status);
    }
    return dado;
  }

  const corpoDoWebhook = (w: { url: string; segredo: string }) => ({
    enabled: true,
    url: w.url,
    byEvents: false,
    base64: false,
    headers: { [CABECALHO_WEBHOOK]: w.segredo, "Content-Type": "application/json" },
    events: EVENTOS_DO_WEBHOOK,
  });
  const nome = (instancia: string) => encodeURIComponent(instancia);

  return {
    async criarInstancia(instancia, webhook) {
      await chamar("POST", "/instance/create", {
        instanceName: instancia,
        integration: "WHATSAPP-BAILEYS",
        qrcode: false,
        // O CRM só conversa um a um: grupos fora, sem puxar o histórico antigo, sem marcar como lido.
        groupsIgnore: true,
        syncFullHistory: false,
        readMessages: false,
        readStatus: false,
        alwaysOnline: false,
        rejectCall: false,
        webhook: corpoDoWebhook(webhook),
      });
    },
    async definirWebhook(instancia, webhook) {
      await chamar("POST", `/webhook/set/${nome(instancia)}`, { webhook: corpoDoWebhook(webhook) });
    },
    async conectar(instancia, numero) {
      const sufixo = numero ? `?number=${encodeURIComponent(numero)}` : "";
      const d = (await chamar("GET", `/instance/connect/${nome(instancia)}${sufixo}`)) as {
        base64?: unknown;
        pairingCode?: unknown;
      } | null;
      return {
        qr: typeof d?.base64 === "string" && d.base64.startsWith("data:image/") ? d.base64 : null,
        codigo: typeof d?.pairingCode === "string" ? d.pairingCode : null,
      };
    },
    async estado(instancia) {
      const d = (await chamar("GET", `/instance/connectionState/${nome(instancia)}`)) as {
        instance?: { state?: unknown };
      } | null;
      const s = d?.instance?.state;
      return s === "open" ? "conectado" : s === "connecting" ? "conectando" : "desconectado";
    },
    async numeroConectado(instancia) {
      const d = await chamar("GET", `/instance/fetchInstances?instanceName=${nome(instancia)}`);
      const primeiro = (Array.isArray(d) ? d[0] : d) as { ownerJid?: unknown } | null;
      const m = typeof primeiro?.ownerJid === "string" ? /^(\d{8,15})/.exec(primeiro.ownerJid) : null;
      return m?.[1] ?? null;
    },
    async desconectar(instancia) {
      await chamar("DELETE", `/instance/logout/${nome(instancia)}`);
    },
    async conferirNumero(instancia, numero) {
      const d = await chamar("POST", `/chat/whatsappNumbers/${nome(instancia)}`, { numbers: [numero] });
      const item = (Array.isArray(d) ? d[0] : d) as { exists?: unknown; jid?: unknown } | null;
      return item?.exists === true && typeof item.jid === "string" && destinoPermitido(item.jid) ? item.jid : null;
    },
    async enviarTexto(instancia, jid, texto) {
      if (!destinoPermitido(jid)) throw new EvolutionErro("destino");
      const d = (await chamar("POST", `/message/sendText/${nome(instancia)}`, {
        number: destinoDeEnvio(jid),
        text: texto,
      })) as { key?: { id?: unknown } } | null;
      const id = d?.key?.id;
      if (typeof id !== "string" || !id) throw new EvolutionErro("recusado");
      return { idExterno: id };
    },
  };
}

// Os testes trocam o cliente inteiro por um falso (nenhuma chamada sai do processo).
type GlobalComSubstituto = typeof globalThis & { __openCrmWhatsapp?: ClienteWhatsapp | null };
function substituto(): ClienteWhatsapp | null {
  return (globalThis as GlobalComSubstituto).__openCrmWhatsapp ?? null;
}
export function definirWhatsappParaTestes(cliente: ClienteWhatsapp | null): void {
  (globalThis as GlobalComSubstituto).__openCrmWhatsapp = cliente;
}

/** Cliente da instalação, ou erro nao_configurado quando faltam as variáveis. */
export function whatsapp(): ClienteWhatsapp {
  const falso = substituto();
  if (falso) return falso;
  const c = configuracao();
  if (!c) throw new EvolutionErro("nao_configurado");
  return criarClienteEvolution({ ...c, fetch });
}
