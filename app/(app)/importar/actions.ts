"use server";

import { revalidatePath } from "next/cache";
import type { Resultado } from "@/lib/resultado";
import { sessaoAtual } from "@/server/auth/sessao";
import { importarPlanilha, type RelatorioImportacao } from "@/server/crm/importar";

export async function acaoImportar(entrada: {
  entidade: string;
  csv: string;
  mapeamento: Record<string, string>;
}): Promise<Resultado<RelatorioImportacao>> {
  const { ctx } = await sessaoAtual();
  const r = await importarPlanilha(ctx, entrada);
  revalidatePath("/contatos");
  revalidatePath("/empresas");
  revalidatePath("/negocios");
  return r;
}
