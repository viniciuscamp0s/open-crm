import { NextResponse } from "next/server";
import { processarFila } from "@/server/fila/fila";
import { log } from "@/server/log";
import { conferirBearer } from "@/server/segredo";
import { agendarRecorrentes, registrarTarefasAgendadas } from "@/server/tarefas-agendadas";

// Cron externo: POST com "Authorization: Bearer <OPEN_CRM_SEGREDO_INTERNO>" roda uma rodada da fila.
// Fail-closed: sem o segredo no ambiente, responde 503 e não roda nada.
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  const conferencia = conferirBearer(
    request.headers.get("authorization"),
    process.env.OPEN_CRM_SEGREDO_INTERNO,
  );
  if (conferencia === "sem_segredo_no_ambiente") {
    return NextResponse.json(
      { error: { code: "segredo_interno_ausente", message: "Defina OPEN_CRM_SEGREDO_INTERNO" } },
      { status: 503 },
    );
  }
  if (conferencia !== "ok") {
    return NextResponse.json(
      { error: { code: "nao_autenticado", message: "Segredo inválido" } },
      { status: 401 },
    );
  }
  try {
    registrarTarefasAgendadas();
    await agendarRecorrentes();
    return NextResponse.json({ ok: true, ...(await processarFila()) });
  } catch (erro) {
    log.erro("tick", "rodada_falhou", erro, { requestId: request.headers.get("x-request-id") });
    return NextResponse.json(
      { error: { code: "falha_interna", message: "Veja o log do servidor" } },
      { status: 500 },
    );
  }
}
