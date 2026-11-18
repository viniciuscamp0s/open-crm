import { sql } from "kysely";
import { NextResponse } from "next/server";
import pacote from "@/package.json";
import { sistema } from "@/server/db/contexto";
import { situacaoDaFila } from "@/server/fila/fila";
import { log } from "@/server/log";
import { conferirBearer } from "@/server/segredo";

// Saúde de verdade: banco e fila, cada um com o tempo da checagem. 503 quando o banco cai.
// Sem o segredo interno, responde só ok/erro; com ele, os detalhes (memória, CPU, fila).
export const dynamic = "force-dynamic";

async function medir<T>(fn: () => Promise<T>): Promise<{ ok: boolean; ms: number; dado?: T; erro?: string }> {
  const inicio = performance.now();
  try {
    const dado = await fn();
    return { ok: true, ms: Math.round(performance.now() - inicio), dado };
  } catch (erro) {
    return {
      ok: false,
      ms: Math.round(performance.now() - inicio),
      erro: erro instanceof Error ? erro.name : "erro",
    };
  }
}

export async function GET(request: Request): Promise<NextResponse> {
  const banco = await medir(() => sql`select 1`.execute(sistema()));
  const fila = await medir(() => situacaoDaFila());
  const ok = banco.ok && fila.ok;
  if (!ok) log.aviso("health", "saude_degradada", { banco: banco.ok, fila: fila.ok });
  const detalhado =
    conferirBearer(request.headers.get("authorization"), process.env.OPEN_CRM_SEGREDO_INTERNO) === "ok";
  const corpo = detalhado
    ? {
        ok,
        versao: pacote.version,
        banco: { ok: banco.ok, ms: banco.ms, erro: banco.erro },
        fila: { ok: fila.ok, ms: fila.ms, ...fila.dado },
        memoriaMB: Math.round(process.memoryUsage().rss / 1048576),
        cpuMs: Math.round(process.cpuUsage().user / 1000),
        ativoHaS: Math.round(process.uptime()),
      }
    : { ok };
  return NextResponse.json(corpo, { status: ok ? 200 : 503 });
}
