import { type NextRequest, NextResponse } from "next/server";

// Antes de toda requisição: carimba o X-Request-Id (o mesmo id aparece no log e na resposta) e manda para
// /entrar quem chega a uma tela interna sem cookie de sessão. É só um atalho: quem decide acesso de verdade
// é o servidor (server/auth/sessao.ts), nunca este arquivo.

const PUBLICAS = [
  "/entrar",
  "/primeiro-acesso",
  "/convite",
  "/api/",
  "/manifest.webmanifest",
  "/icon.svg",
  "/favicon.ico",
];
const ID_VALIDO = /^[A-Za-z0-9._-]{8,64}$/;

export function proxy(request: NextRequest) {
  const recebido = request.headers.get("x-request-id");
  const requestId = recebido && ID_VALIDO.test(recebido) ? recebido : crypto.randomUUID();
  const { pathname, search } = request.nextUrl;
  const temSessao = request.cookies.getAll().some((c) => c.name.endsWith("better-auth.session_token"));
  if (!temSessao && !PUBLICAS.some((p) => pathname.startsWith(p))) {
    const destino = new URL("/entrar", request.url);
    if (pathname !== "/") destino.searchParams.set("voltar", `${pathname}${search}`);
    const resposta = NextResponse.redirect(destino);
    resposta.headers.set("x-request-id", requestId);
    return resposta;
  }
  const headers = new Headers(request.headers);
  headers.set("x-request-id", requestId);
  const resposta = NextResponse.next({ request: { headers } });
  resposta.headers.set("x-request-id", requestId);
  return resposta;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
