import { NextResponse } from "next/server";
import pacote from "@/package.json";

// Vivo: o processo responde. Não toca no banco (para isso há /api/health/deep).
export const dynamic = "force-dynamic";

export function GET(): NextResponse {
  return NextResponse.json({ ok: true, versao: pacote.version });
}
