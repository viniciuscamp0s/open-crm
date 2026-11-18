import "server-only";
import { NextResponse } from "next/server";
import { chaveDoPedido } from "@/lib/api/chave";
import type { CodigoErro } from "@/lib/erros";
import { falha, type Resultado } from "@/lib/resultado";
import type { Ctx } from "@/server/crm/base";
import { lerCorpo } from "@/server/http/corpo";
import { dentroDoLimite } from "@/server/http/limite";
import { log } from "@/server/log";
import { autenticarChave } from "./chaves";

// Moldura de toda rota da API v1 (docs/api.md): autentica a chave, aplica o limite por chave, lê o corpo
// com teto, valida e converte o Resultado em HTTP com código de erro fixo. Resposta de sucesso:
// { "data": ... }; erro: { "error": { "code", "message", "campos"? } }. X-Request-Id em toda resposta.

export const TETO_CORPO_API = 256 * 1024;
export const REQUISICOES_POR_MINUTO = 120;

const STATUS: Partial<Record<CodigoErro, number>> = {
  nao_autenticado: 401,
  sem_permissao: 403,
  nao_encontrado: 404,
  conflito: 409,
  telefone_em_uso: 409,
  arquivo_grande: 413,
  muitas_requisicoes: 429,
  falha_interna: 500,
};

export function statusDoErro(code: CodigoErro): number {
  return STATUS[code] ?? 422;
}

export function respostaApi<T>(r: Resultado<T>, statusOk = 200, requestId?: string | null): NextResponse {
  const cabecalhos = requestId ? { "x-request-id": requestId } : undefined;
  if (r.ok) return NextResponse.json({ data: r.data }, { status: statusOk, headers: cabecalhos });
  return NextResponse.json({ error: r.error }, { status: statusDoErro(r.error.code), headers: cabecalhos });
}

type Manipulador = (p: {
  ctx: Ctx;
  corpo: unknown;
  url: URL;
  params: Record<string, string>;
  requestId: string | null;
}) => Promise<NextResponse>;

/** Envolve a rota: tudo que é comum a todas fica aqui, e erro inesperado vira falha_interna com log. */
export function rotaApi(fn: Manipulador) {
  return async (
    request: Request,
    contexto?: { params: Promise<Record<string, string>> },
  ): Promise<NextResponse> => {
    const requestId = request.headers.get("x-request-id");
    try {
      const auth = await autenticarChave(
        chaveDoPedido(request.headers.get("authorization"), request.headers.get("x-api-key")),
      );
      if (!auth.ok) return respostaApi(auth, 200, requestId);
      if (!dentroDoLimite(`api:${auth.data.chaveId}`, REQUISICOES_POR_MINUTO))
        return respostaApi(falha("muitas_requisicoes"), 200, requestId);
      let corpo: unknown = null;
      if (request.method !== "GET" && request.method !== "DELETE") {
        const bruto = await lerCorpo(request, TETO_CORPO_API);
        if (bruto === null) return respostaApi(falha("arquivo_grande"), 200, requestId);
        try {
          corpo = bruto ? JSON.parse(bruto) : {};
        } catch {
          return respostaApi(falha("dados_invalidos"), 200, requestId);
        }
        if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo))
          return respostaApi(falha("dados_invalidos"), 200, requestId);
      }
      const ctx = { ...auth.data.ctx, requestId: requestId ?? undefined };
      const params = (await contexto?.params) ?? {};
      return await fn({ ctx, corpo, url: new URL(request.url), params, requestId });
    } catch (erro) {
      log.erro("api", "falha_inesperada", erro, { requestId });
      return respostaApi(falha("falha_interna"), 200, requestId);
    }
  };
}
