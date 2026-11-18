"use server";

import { revalidatePath } from "next/cache";
import { type EstadoForm, lerForm, paraEstado } from "@/app/_acoes";
import { sessaoAtual } from "@/server/auth/sessao";
import { atualizarEstado, conectarWhatsapp, desconectarWhatsapp } from "@/server/whatsapp/canal";

export async function acaoConectar(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await conectarWhatsapp(ctx, { modo: f.modo, numero: f.numero });
  revalidatePath("/config/whatsapp");
  return paraEstado(r);
}

export async function acaoAtualizarEstado(): Promise<{ estado: string | null }> {
  const { ctx } = await sessaoAtual();
  const r = await atualizarEstado(ctx);
  return { estado: r.ok ? (r.data.canal?.estado ?? null) : null };
}

export async function acaoDesconectar(): Promise<void> {
  const { ctx } = await sessaoAtual();
  await desconectarWhatsapp(ctx);
  revalidatePath("/config/whatsapp");
}
