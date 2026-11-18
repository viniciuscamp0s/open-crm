import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Assinatura do webhook de saída (docs/api.md): HMAC-SHA256 de "<timestamp>.<corpo>" com o segredo do
// webhook. Cabeçalho: "X-OpenCRM-Assinatura: t=<unix>,v1=<hex>". Quem recebe recalcula e recusa se não
// bater ou se o timestamp tiver mais de 5 minutos (repetição de pedido antigo).

export const CABECALHO_ASSINATURA = "x-opencrm-assinatura";
export const TOLERANCIA_S = 300;

export function novoSegredoDeWebhook(): string {
  return `whsec_${randomBytes(32).toString("base64url")}`;
}

export function assinar(segredo: string, corpo: string, unix: number): string {
  const v1 = createHmac("sha256", segredo).update(`${unix}.${corpo}`).digest("hex");
  return `t=${unix},v1=${v1}`;
}

/** O mesmo que quem recebe deve fazer (exemplo em docs/api.md). */
export function conferirAssinatura(segredo: string, corpo: string, cabecalho: string, agoraUnix: number): boolean {
  const t = Number(/(?:^|,)t=(\d+)/.exec(cabecalho)?.[1]);
  const v1 = /(?:^|,)v1=([0-9a-f]{64})/.exec(cabecalho)?.[1];
  if (!t || !v1 || Math.abs(agoraUnix - t) > TOLERANCIA_S) return false;
  const esperado = Buffer.from(assinar(segredo, corpo, t).split("v1=")[1] ?? "", "hex");
  const recebido = Buffer.from(v1, "hex");
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido);
}
