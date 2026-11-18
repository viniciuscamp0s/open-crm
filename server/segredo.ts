import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

// Conferência de "Authorization: Bearer <segredo>" em tempo constante, e fail-closed: sem o segredo no
// ambiente, nada passa (a rota responde 503 e diz qual variável falta).

export type Conferencia = "ok" | "sem_segredo_no_ambiente" | "recusado";

export function conferirBearer(cabecalho: string | null, esperado: string | undefined): Conferencia {
  if (!esperado || esperado.length < 32) return "sem_segredo_no_ambiente";
  const recebido = /^Bearer\s+(.+)$/i.exec(cabecalho ?? "")?.[1] ?? "";
  // Compara os hashes: mesmo tamanho sempre, então o tempo não revela o comprimento do segredo.
  const a = createHash("sha256").update(recebido).digest();
  const b = createHash("sha256").update(esperado).digest();
  return timingSafeEqual(a, b) && recebido.length > 0 ? "ok" : "recusado";
}
