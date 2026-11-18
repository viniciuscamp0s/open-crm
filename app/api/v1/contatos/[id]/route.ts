import { ok } from "@/lib/resultado";
import { atualizarContato, contatoParaApi } from "@/server/api/recursos";
import { respostaApi, rotaApi } from "@/server/api/http";
import { obterContato } from "@/server/crm/contatos";

// GET e PATCH /api/v1/contatos/:id (docs/api.md). PATCH muda só os campos enviados.
export const dynamic = "force-dynamic";

export const GET = rotaApi(async ({ ctx, params, requestId }) => {
  const r = await obterContato(ctx, params.id);
  return respostaApi(r.ok ? ok(contatoParaApi(r.data.contato)) : r, 200, requestId);
});

export const PATCH = rotaApi(async ({ ctx, params, corpo, requestId }) =>
  respostaApi(await atualizarContato(ctx, params.id ?? "", corpo as Record<string, unknown>), 200, requestId),
);
