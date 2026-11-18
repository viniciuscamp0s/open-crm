import { listarNegociosApi } from "@/server/api/recursos";
import { respostaApi, rotaApi } from "@/server/api/http";
import { salvarNegocio } from "@/server/crm/negocios";

// GET /api/v1/negocios?funil_id=&etapa_id=&contato_id=&status=&pagina= e POST /api/v1/negocios (docs/api.md).
export const dynamic = "force-dynamic";

export const GET = rotaApi(async ({ ctx, url, requestId }) => {
  const r = await listarNegociosApi(ctx, Object.fromEntries(url.searchParams));
  return respostaApi(r.ok ? { ok: true, data: { itens: r.data.itens, tem_mais: r.data.temMais, pagina: r.data.pagina } } : r, 200, requestId);
});

export const POST = rotaApi(async ({ ctx, corpo, requestId }) => {
  const { id: _ignorado, ...dados } = corpo as Record<string, unknown>;
  return respostaApi(await salvarNegocio(ctx, dados), 201, requestId);
});
