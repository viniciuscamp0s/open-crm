import "server-only";
import { createHmac } from "node:crypto";

const HOST = "https://graph.facebook.com";
const TEMPO_LIMITE_MS = 15_000;
const TETO_RESPOSTA = 1024 * 1024;
const CACHE_MS = 60 * 60_000;
const MAX_CACHE = 500;

export type LeadGraph = {
  id: string;
  created_time: string;
  form_id: string | null;
  ad_id: string | null;
  field_data: unknown[];
};

export interface ClienteGraph {
  lerLead(leadgenId: string, token: string): Promise<LeadGraph>;
  lerPerguntas(formId: string, token: string): Promise<Record<string, string>>;
  assinarPagina(pageId: string, token: string): Promise<void>;
  conferirToken(pageId: string, token: string): Promise<{ id: string; name: string }>;
}

export class ErroGraph extends Error {
  override name = "ErroGraph";
  constructor(
    readonly status: number | null,
    readonly repetivel: boolean,
    readonly codigo: number | null = null,
  ) {
    super(`graph_${codigo ?? status ?? "sem_resposta"}`);
  }
}

const cachePerguntas = new Map<string, { ate: number; perguntas: Record<string, string> }>();

function versao(): string {
  const v = process.env.META_GRAPH_VERSAO;
  return v && /^v\d+\.\d+$/.test(v) ? v : "v24.0";
}

async function lerResposta(resposta: Response): Promise<unknown> {
  if (Number(resposta.headers.get("content-length")) > TETO_RESPOSTA)
    throw new ErroGraph(resposta.status, false);
  const texto = await resposta.text();
  if (texto.length > TETO_RESPOSTA) throw new ErroGraph(resposta.status, false);
  try {
    return texto ? JSON.parse(texto) : null;
  } catch {
    throw new ErroGraph(resposta.status, false);
  }
}

function codigoDoErro(dado: unknown): number | null {
  if (!dado || typeof dado !== "object") return null;
  const erro = (dado as { error?: unknown }).error;
  if (!erro || typeof erro !== "object") return null;
  const codigo = (erro as { code?: unknown }).code;
  return typeof codigo === "number" ? codigo : null;
}

function repetivel(status: number, codigo: number | null): boolean {
  return status === 429 || status >= 500 || codigo === 4 || codigo === 17 || codigo === 32 || codigo === 613;
}

export function criarClienteGraph(fetchFn: typeof fetch): ClienteGraph {
  async function chamar(
    metodo: "GET" | "POST",
    caminho: string,
    token: string,
    corpo?: URLSearchParams,
  ): Promise<unknown> {
    const segredo = process.env.META_APP_SECRET;
    const prova = segredo ? createHmac("sha256", segredo).update(token).digest("hex") : null;
    const url = new URL(`${HOST}/${versao()}${caminho}`);
    if (metodo === "GET" && prova) url.searchParams.set("appsecret_proof", prova);
    if (metodo === "POST" && prova) {
      corpo ??= new URLSearchParams();
      corpo.set("appsecret_proof", prova);
    }
    let resposta: Response;
    try {
      resposta = await fetchFn(url, {
        method: metodo,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(metodo === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        },
        body: corpo?.toString(),
        cache: "no-store",
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
    } catch {
      throw new ErroGraph(null, true);
    }
    const dado = await lerResposta(resposta);
    if (!resposta.ok) {
      const codigo = codigoDoErro(dado);
      throw new ErroGraph(resposta.status, repetivel(resposta.status, codigo), codigo);
    }
    return dado;
  }

  return {
    async lerLead(leadgenId, token) {
      const d = (await chamar(
        "GET",
        `/${encodeURIComponent(leadgenId)}?fields=id,created_time,form_id,ad_id,field_data`,
        token,
      )) as Partial<LeadGraph> | null;
      if (!d || typeof d.id !== "string" || typeof d.created_time !== "string" || !Array.isArray(d.field_data))
        throw new ErroGraph(200, false);
      return {
        id: d.id,
        created_time: d.created_time,
        form_id: typeof d.form_id === "string" ? d.form_id : null,
        ad_id: typeof d.ad_id === "string" ? d.ad_id : null,
        field_data: d.field_data,
      };
    },
    async lerPerguntas(formId, token) {
      const agora = Date.now();
      const guardado = cachePerguntas.get(formId);
      if (guardado && guardado.ate > agora) return guardado.perguntas;
      const d = (await chamar("GET", `/${encodeURIComponent(formId)}?fields=questions`, token)) as {
        questions?: unknown;
      } | null;
      const perguntas: Record<string, string> = {};
      if (Array.isArray(d?.questions)) {
        for (const q of d.questions) {
          if (!q || typeof q !== "object") continue;
          const { key, label } = q as { key?: unknown; label?: unknown };
          if (typeof key === "string" && typeof label === "string") perguntas[key.toLowerCase()] = label;
        }
      }
      if (cachePerguntas.size >= MAX_CACHE) cachePerguntas.delete(cachePerguntas.keys().next().value ?? "");
      cachePerguntas.set(formId, { ate: agora + CACHE_MS, perguntas });
      return perguntas;
    },
    async assinarPagina(pageId, token) {
      await chamar("POST", `/${encodeURIComponent(pageId)}/subscribed_apps`, token, new URLSearchParams({ subscribed_fields: "leadgen" }));
    },
    async conferirToken(pageId, token) {
      const d = (await chamar("GET", `/${encodeURIComponent(pageId)}?fields=id,name`, token)) as {
        id?: unknown;
        name?: unknown;
      } | null;
      if (typeof d?.id !== "string" || typeof d.name !== "string" || d.id !== pageId) throw new ErroGraph(200, false);
      return { id: d.id, name: d.name };
    },
  };
}

type GlobalComGraph = typeof globalThis & { __openCrmGraph?: ClienteGraph | null };
export function definirGraphParaTestes(falso: ClienteGraph | null): void {
  (globalThis as GlobalComGraph).__openCrmGraph = falso;
}

function cliente(): ClienteGraph {
  return (globalThis as GlobalComGraph).__openCrmGraph ?? criarClienteGraph(fetch);
}

export const lerLead = (leadgenId: string, token: string) => cliente().lerLead(leadgenId, token);
export const lerPerguntas = (formId: string, token: string) => cliente().lerPerguntas(formId, token);
export const assinarPagina = (pageId: string, token: string) => cliente().assinarPagina(pageId, token);
export const conferirToken = (pageId: string, token: string) => cliente().conferirToken(pageId, token);
