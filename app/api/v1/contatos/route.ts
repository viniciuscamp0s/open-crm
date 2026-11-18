import { ok } from "@/lib/resultado";
import { respostaApi, rotaApi } from "@/server/api/http";
import { listarContatos, salvarContato } from "@/server/crm/contatos";

// GET /api/v1/contatos?busca=&pagina= e POST /api/v1/contatos (docs/api.md).
export const dynamic = "force-dynamic";

export const GET = rotaApi(async ({ ctx, url, requestId }) => {
  const r = await listarContatos(ctx, {
    termo: url.searchParams.get("busca") ?? "",
    pagina: url.searchParams.get("pagina") ?? 1,
  });
  return respostaApi(r.ok ? ok({ itens: r.data.itens, tem_mais: r.data.temMais, pagina: r.data.pagina }) : r, 200, requestId);
});

export const POST = rotaApi(async ({ ctx, corpo, requestId }) => {
  const { id: _ignorado, ...dados } = corpo as Record<string, unknown>;
  return respostaApi(await salvarContato(ctx, dados), 201, requestId);
});
