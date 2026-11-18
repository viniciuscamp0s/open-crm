import { ok } from "@/lib/resultado";
import { atualizarNegocio, negocioParaApi } from "@/server/api/recursos";
import { respostaApi, rotaApi } from "@/server/api/http";
import { obterNegocio } from "@/server/crm/negocios";

// GET e PATCH /api/v1/negocios/:id (docs/api.md). PATCH aceita dados, etapaId e status (ganho, perdido,
// aberto) com motivo; aplica nessa ordem.
export const dynamic = "force-dynamic";

export const GET = rotaApi(async ({ ctx, params, requestId }) => {
  const r = await obterNegocio(ctx, params.id);
  return respostaApi(r.ok ? ok(negocioParaApi(r.data.negocio)) : r, 200, requestId);
});

export const PATCH = rotaApi(async ({ ctx, params, corpo, requestId }) =>
  respostaApi(await atualizarNegocio(ctx, params.id ?? "", corpo as Record<string, unknown>), 200, requestId),
);
