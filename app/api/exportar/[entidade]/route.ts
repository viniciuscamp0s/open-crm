import { NextResponse } from "next/server";
import { diaLocal } from "@/lib/agenda";
import { sessaoAtual } from "@/server/auth/sessao";
import { ENTIDADES_EXPORTAVEIS, type EntidadeExportavel, exportarCsv } from "@/server/crm/exportar";

export const dynamic = "force-dynamic";

export async function GET(_: Request, contexto: RouteContext<"/api/exportar/[entidade]">): Promise<Response> {
  const { entidade } = await contexto.params;
  if (!(ENTIDADES_EXPORTAVEIS as readonly string[]).includes(entidade)) {
    return NextResponse.json(
      { error: { code: "nao_encontrado", message: "Exportação inexistente" } },
      { status: 404 },
    );
  }
  const { ctx } = await sessaoAtual();
  const r = await exportarCsv(ctx, entidade as EntidadeExportavel);
  if (!r.ok)
    return NextResponse.json({ error: r.error }, { status: r.error.code === "sem_permissao" ? 403 : 500 });
  return new Response(r.data.csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${entidade}-${diaLocal(new Date())}.csv"`,
      "cache-control": "no-store",
    },
  });
}
