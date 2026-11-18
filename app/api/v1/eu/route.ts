import { espacoDaChave } from "@/server/api/recursos";
import { respostaApi, rotaApi } from "@/server/api/http";

// GET /api/v1/eu: confere a chave e diz de qual espaço ela é (docs/api.md).
export const dynamic = "force-dynamic";

export const GET = rotaApi(async ({ ctx, requestId }) => respostaApi(await espacoDaChave(ctx), 200, requestId));
