import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// Cifra de segredo de integração guardado no banco (token da Evolution, chave do provedor de IA: etapa 2).
// AES-256-GCM, chave derivada de OPEN_CRM_CHAVE_CIFRA. Formato: "v1.<iv>.<tag>.<dado>" em base64url.
// Sem a variável, recusa (fail-closed): segredo nunca vai para o banco em claro.

const VERSAO = "v1";

function chave(): Buffer {
  const base = process.env.OPEN_CRM_CHAVE_CIFRA;
  if (!base || base.length < 32) {
    throw new Error("OPEN_CRM_CHAVE_CIFRA ausente ou curta (veja docs/erros.md, chave_cifra_ausente)");
  }
  return createHash("sha256").update(base).digest();
}

export function cifrar(texto: string): string {
  const iv = randomBytes(12);
  const cifrador = createCipheriv("aes-256-gcm", chave(), iv);
  const dado = Buffer.concat([cifrador.update(texto, "utf8"), cifrador.final()]);
  return [
    VERSAO,
    iv.toString("base64url"),
    cifrador.getAuthTag().toString("base64url"),
    dado.toString("base64url"),
  ].join(".");
}

export function decifrar(guardado: string): string {
  const [versao, iv, tag, dado] = guardado.split(".");
  if (versao !== VERSAO || !iv || !tag || !dado) throw new Error("segredo_cifrado_invalido");
  const decifrador = createDecipheriv("aes-256-gcm", chave(), Buffer.from(iv, "base64url"));
  decifrador.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decifrador.update(Buffer.from(dado, "base64url")), decifrador.final()]).toString(
    "utf8",
  );
}
