import "server-only";
import { lookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { conferirUrlDeWebhook, ehIpLiteral, ipProibido } from "@/lib/webhooks/rede";

// Envio do webhook com anti-SSRF de verdade: o IP é conferido no momento da conexão (função lookup do
// próprio socket), então um nome que resolve para um IP público na conferência e para 127.0.0.1 na hora
// de conectar (DNS rebinding) é barrado do mesmo jeito. Não segue redirecionamento, tempo máximo de 10 s,
// lê no máximo 4 KB da resposta.

export const TEMPO_MAXIMO_MS = 10_000;
const TETO_RESPOSTA = 4096;

export const redeInternaLiberada = () => process.env.OPEN_CRM_WEBHOOK_REDE_INTERNA === "1";

export type RespostaPost = { ok: true; status: number } | { ok: false; status: number | null; erro: string };

export class EnderecoBloqueado extends Error {
  override name = "EnderecoBloqueado";
}

function lookupSeguro(permitirInterna: boolean): LookupFunction {
  return (host, opcoes, cb) => {
    lookup(host, { ...opcoes, all: true }, (erro, enderecos) => {
      if (erro) return cb(erro, "", 0);
      const lista = Array.isArray(enderecos) ? enderecos : [];
      const ruim = lista.find((e) => ipProibido(e.address));
      if (!lista.length) return cb(new Error("sem_endereco"), "", 0);
      if (ruim && !permitirInterna) return cb(new EnderecoBloqueado(`endereco_bloqueado: ${host}`), "", 0);
      if (opcoes.all) return cb(null, lista);
      const [primeiro] = lista;
      return cb(null, primeiro?.address ?? "", primeiro?.family ?? 4);
    });
  };
}

export function postarSeguro(
  url: string,
  corpo: string,
  cabecalhos: Record<string, string>,
  permitirInterna: boolean = redeInternaLiberada(),
): Promise<RespostaPost> {
  const conf = conferirUrlDeWebhook(url, permitirInterna);
  if (!conf.ok) return Promise.resolve({ ok: false, status: null, erro: conf.motivo });
  const alvo = conf.url;
  const host = alvo.hostname.replace(/^\[|\]$/g, "");
  if (ehIpLiteral(host) && ipProibido(host) && !permitirInterna)
    return Promise.resolve({ ok: false, status: null, erro: "endereco_interno" });
  const modulo = alvo.protocol === "https:" ? https : http;
  return new Promise((resolve) => {
    const pedido = modulo.request(
      alvo,
      {
        method: "POST",
        headers: { ...cabecalhos, "content-length": Buffer.byteLength(corpo) },
        lookup: lookupSeguro(permitirInterna),
        timeout: TEMPO_MAXIMO_MS,
        agent: false,
      },
      (res) => {
        let lido = 0;
        res.on("data", (parte: Buffer) => {
          lido += parte.length;
          if (lido > TETO_RESPOSTA) res.destroy();
        });
        const fim = () => {
          const status = res.statusCode ?? 0;
          resolve(status >= 200 && status < 300 ? { ok: true, status } : { ok: false, status, erro: `http_${status}` });
        };
        res.on("end", fim);
        res.on("close", fim);
      },
    );
    pedido.on("timeout", () => pedido.destroy(new Error("tempo_esgotado")));
    pedido.on("error", (erro) =>
      resolve({
        ok: false,
        status: null,
        erro: erro instanceof EnderecoBloqueado || erro.message.startsWith("endereco_bloqueado")
          ? "endereco_bloqueado"
          : erro.message.slice(0, 200),
      }),
    );
    pedido.end(corpo);
  });
}
