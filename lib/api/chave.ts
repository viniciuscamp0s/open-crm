// Formato da chave da API v1: "ocrm_<prefixo>_<segredo>". O prefixo (12 hex) acha a chave no banco sem
// revelar nada; o segredo (43 caracteres base64url, 32 bytes) só existe na tela no momento da criação.
// No banco fica só o sha256 do segredo (server/api/chaves.ts).

const FORMATO = /^ocrm_([0-9a-f]{12})_([A-Za-z0-9_-]{43})$/;

export function lerChave(bruta: string | null | undefined): { prefixo: string; segredo: string } | null {
  const m = FORMATO.exec((bruta ?? "").trim());
  return m?.[1] && m[2] ? { prefixo: m[1], segredo: m[2] } : null;
}

export function montarChave(prefixo: string, segredo: string): string {
  return `ocrm_${prefixo}_${segredo}`;
}

/** Tira a chave do cabeçalho: "Authorization: Bearer ocrm_..." ou "X-Api-Key: ocrm_...". */
export function chaveDoPedido(authorization: string | null, xApiKey: string | null): string | null {
  const bearer = /^Bearer\s+(\S+)$/i.exec(authorization ?? "")?.[1];
  return bearer ?? (xApiKey?.trim() || null);
}
