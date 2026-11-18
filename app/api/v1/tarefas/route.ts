import { respostaApi, rotaApi } from "@/server/api/http";
import { salvarTarefa } from "@/server/crm/tarefas";

// POST /api/v1/tarefas (docs/api.md). venceEm no formato AAAA-MM-DDTHH:MM, no fuso da instalação.
export const dynamic = "force-dynamic";

export const POST = rotaApi(async ({ ctx, corpo, requestId }) => {
  const { id: _ignorado, ...dados } = corpo as Record<string, unknown>;
  return respostaApi(await salvarTarefa(ctx, dados), 201, requestId);
});
