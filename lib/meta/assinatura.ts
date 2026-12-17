import { createHmac, timingSafeEqual } from "node:crypto";

export function assinaturaValida(corpoBruto: string, cabecalho: string | null, segredo: string): boolean {
  if (!segredo || !cabecalho?.startsWith("sha256=")) return false;
  const recebido = cabecalho.slice(7);
  if (!/^[0-9a-f]{64}$/.test(recebido)) return false;
  const esperado = createHmac("sha256", segredo).update(corpoBruto).digest();
  const informado = Buffer.from(recebido, "hex");
  return informado.length === esperado.length && timingSafeEqual(informado, esperado);
}
