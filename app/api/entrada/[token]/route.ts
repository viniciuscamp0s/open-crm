import { NextResponse } from "next/server";
import { ipDoVisitante } from "@/lib/ip";
import { falha } from "@/lib/resultado";
import { statusDoErro } from "@/server/api/http";
import { receberLead } from "@/server/entrada/receber";
import { lerCorpo } from "@/server/http/corpo";
import { dentroDoLimite } from "@/server/http/limite";

// Link de entrada de lead (docs/api.md): POST de formulário de site (urlencoded ou multipart), de n8n ou
// Zapier (JSON). Aberto a qualquer origem (CORS), porque o formulário mora no site de quem instala. O link
// só cria lead e não devolve dado nenhum; limite de 20 por minuto por visitante e 300 por minuto por link.
export const dynamic = "force-dynamic";

const TETO = 64 * 1024;
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
};

export function OPTIONS(): NextResponse {
  return new NextResponse(null, { status: 204, headers: CORS });
}

const PAGINA_OK = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Recebido</title><body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1>Recebemos seus dados</h1><p>Em breve entraremos em contato.</p></body></html>`;

async function lerCampos(request: Request, bruto: string): Promise<Record<string, unknown> | null> {
  const tipo = request.headers.get("content-type") ?? "";
  if (tipo.includes("application/json")) {
    try {
      const v = JSON.parse(bruto || "{}");
      return v && typeof v === "object" && !Array.isArray(v) ? v : null;
    } catch {
      return null;
    }
  }
  if (tipo.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(bruto));
  if (tipo.includes("multipart/form-data")) {
    try {
      const form = await new Response(bruto, { headers: { "content-type": tipo } }).formData();
      return Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
    } catch {
      return null;
    }
  }
  return null;
}

const TETO_GLOBAL_POR_MINUTO = 1_000;

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }): Promise<NextResponse> {
  const requestId = request.headers.get("x-request-id");
  const { token } = await params;
  const json = (request.headers.get("content-type") ?? "").includes("application/json");
  const erro = (code: Parameters<typeof falha>[0]) => {
    const r = falha(code);
    return NextResponse.json(r.ok ? {} : { error: r.error }, { status: statusDoErro(code), headers: CORS });
  };
  // Sem proxy reverso confiável à frente (OPEN_CRM_PROXIES), o cabeçalho pode ser inventado: aí vale só o
  // teto por link (300 por minuto), que nenhum cabeçalho contorna.
  const confiaveis = ["127.0.0.1/32", "::1", ...(process.env.OPEN_CRM_PROXIES ?? "").split(",").map((s) => s.trim()).filter(Boolean)];
  const visitante = ipDoVisitante(request.headers.get("x-forwarded-for"), confiaveis) ?? "?";
  // Token fora do formato nem entra no limitador (senão cada token inventado vira uma chave nova na memória).
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return erro("nao_encontrado");
  // Teto global da rota: limita quantas chaves novas (token e visitante) entram no limitador por minuto.
  if (!dentroDoLimite("entrada:global", TETO_GLOBAL_POR_MINUTO)) return erro("muitas_requisicoes");
  // O teto por visitante vem antes: quem estoura o dele não consome o teto do link.
  if (!dentroDoLimite(`entrada:${token}:${visitante}`, 20) || !dentroDoLimite(`entrada:${token}`, 300))
    return erro("muitas_requisicoes");
  const bruto = await lerCorpo(request, TETO);
  if (bruto === null) return erro("arquivo_grande");
  const campos = await lerCampos(request, bruto);
  if (!campos) return erro("dados_invalidos");
  const r = await receberLead(token, campos, requestId);
  if (!r.ok) return erro(r.error.code);
  if (!json) {
    if (r.data.urlObrigado) return NextResponse.redirect(r.data.urlObrigado, { status: 303, headers: CORS });
    return new NextResponse(PAGINA_OK, { status: 200, headers: { ...CORS, "content-type": "text/html; charset=utf-8" } });
  }
  // Resposta igual para contato novo, já existente ou robô: o link público não revela quem já está no CRM.
  // Quem precisa dos ids usa a API v1, com chave.
  return NextResponse.json({ ok: true }, { status: 201, headers: CORS });
}
