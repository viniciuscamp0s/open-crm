import { ok } from "@/lib/resultado";
import { respostaApi, rotaApi } from "@/server/api/http";
import { listarFunis } from "@/server/crm/funis";

// GET /api/v1/funis: funis e etapas, com os ids que a criação e o movimento de negócio usam (docs/api.md).
export const dynamic = "force-dynamic";

export const GET = rotaApi(async ({ ctx, requestId }) => {
  const r = await listarFunis(ctx);
  return respostaApi(
    r.ok
      ? ok(
          r.data.map((f) => ({
            id: f.id,
            nome: f.nome,
            padrao: f.padrao,
            etapas: f.etapas.map((e) => ({ id: e.id, nome: e.nome, posicao: e.posicao, probabilidade: e.probabilidade, prazo_dias: e.prazo_dias })),
          })),
        )
      : r,
    200,
    requestId,
  );
});
