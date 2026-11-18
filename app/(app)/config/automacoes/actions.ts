"use server";

import { revalidatePath } from "next/cache";
import { type EstadoForm, paraEstado } from "@/app/_acoes";
import { falha } from "@/lib/resultado";
import { sessaoAtual } from "@/server/auth/sessao";
import { excluirAutomacao, ligarAutomacao, salvarAutomacao } from "@/server/automacoes/config";

// Ações da tela de automações. O editor manda a automação inteira num campo "json".

export async function acaoSalvarAutomacao(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  let entrada: unknown;
  try {
    entrada = JSON.parse(String(dados.get("json") ?? ""));
  } catch {
    return paraEstado(falha("dados_invalidos"));
  }
  const r = await salvarAutomacao(ctx, entrada);
  revalidatePath("/config/automacoes");
  return paraEstado(r);
}

export async function acaoLigarAutomacao(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await ligarAutomacao(ctx, { id: String(dados.get("id")), ativo: dados.get("ativo") === "1" });
  revalidatePath("/config/automacoes");
}

export async function acaoExcluirAutomacao(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await excluirAutomacao(ctx, String(dados.get("id")));
  revalidatePath("/config/automacoes");
}
