import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { assinaturaValida } from "@/lib/meta/assinatura";
import { lerNotificacao } from "@/lib/meta/webhook";
import { lerCorpo } from "@/server/http/corpo";
import { log } from "@/server/log";
import { receberNotificacao } from "@/server/meta/receber";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TETO_CORPO = 1024 * 1024;

function iguais(a: string, b: string): boolean {
  const aa = Buffer.from(a);
  const bb = Buffer.from(b);
  return aa.length === bb.length && aa.length > 0 && timingSafeEqual(aa, bb);
}

export async function GET(request: Request): Promise<Response> {
  const token = process.env.META_VERIFY_TOKEN;
  const q = new URL(request.url).searchParams;
  const challenge = q.get("hub.challenge") ?? "";
  if (
    !token ||
    q.get("hub.mode") !== "subscribe" ||
    !iguais(q.get("hub.verify_token") ?? "", token) ||
    !/^\d{1,100}$/.test(challenge)
  )
    return new Response(null, { status: 403 });
  return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

export async function POST(request: Request): Promise<NextResponse> {
  const segredo = process.env.META_APP_SECRET;
  if (!segredo) return NextResponse.json({ error: { code: "meta_nao_configurada" } }, { status: 503 });
  const bruto = await lerCorpo(request, TETO_CORPO);
  if (bruto === null) return NextResponse.json({ error: { code: "arquivo_grande" } }, { status: 413 });
  if (!assinaturaValida(bruto, request.headers.get("x-hub-signature-256"), segredo))
    return NextResponse.json({ error: { code: "nao_autenticado" } }, { status: 401 });
  let json: unknown;
  try {
    json = JSON.parse(bruto);
  } catch {
    return NextResponse.json({ error: { code: "dados_invalidos" } }, { status: 400 });
  }
  try {
    await receberNotificacao(lerNotificacao(json));
    return NextResponse.json({ ok: true });
  } catch (erro) {
    log.erro("meta", "meta_webhook_falhou", erro, { requestId: request.headers.get("x-request-id") ?? undefined });
    return NextResponse.json({ error: { code: "falha_interna" } }, { status: 500 });
  }
}
