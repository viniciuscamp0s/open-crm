"use server";

import { revalidatePath } from "next/cache";
import { type EstadoForm, lerForm, paraEstado } from "@/app/_acoes";
import { sessaoAtual } from "@/server/auth/sessao";
import { controlarConversa, enviarComoEquipe } from "@/server/whatsapp/conversas";

// Ações da caixa de entrada. Permissão e validação ficam em server/whatsapp/conversas.ts.

export async function acaoEnviar(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await enviarComoEquipe(ctx, { conversaId: f.conversaId, texto: f.texto ?? "" });
  revalidatePath(`/conversas/${f.conversaId}`);
  return paraEstado(r);
}

export async function acaoControlar(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  await controlarConversa(ctx, { conversaId: f.conversaId, acao: f.acao });
  revalidatePath(`/conversas/${f.conversaId}`);
}
