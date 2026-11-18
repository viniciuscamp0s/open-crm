"use server";

import { revalidatePath } from "next/cache";
import { type EstadoForm, lerForm, paraEstado } from "@/app/_acoes";
import { criarChave, revogarChave } from "@/server/api/chaves";
import { sessaoAtual } from "@/server/auth/sessao";
import { criarLink, excluirLink, ligarLink } from "@/server/entrada/links";
import { criarWebhook, excluirWebhook, ligarWebhook, reenviarEntrega } from "@/server/webhooks/config";

// Ações da tela de integrações. Chave de API e segredo de webhook voltam só aqui, uma vez.

const atualizar = () => revalidatePath("/config/integracoes");

export async function acaoCriarChave(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await criarChave(ctx, lerForm(dados));
  atualizar();
  return paraEstado(r);
}

export async function acaoRevogarChave(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await revogarChave(ctx, String(dados.get("id")));
  atualizar();
}

export async function acaoCriarWebhook(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await criarWebhook(ctx, { nome: f.nome, url: f.url, eventos: dados.getAll("eventos").map(String) });
  atualizar();
  return paraEstado(r);
}

export async function acaoLigarWebhook(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await ligarWebhook(ctx, { id: String(dados.get("id")), ativo: dados.get("ativo") === "1" });
  atualizar();
}

export async function acaoExcluirWebhook(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await excluirWebhook(ctx, String(dados.get("id")));
  atualizar();
}

export async function acaoReenviar(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await reenviarEntrega(ctx, String(dados.get("id")));
  atualizar();
}

export async function acaoCriarLink(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await criarLink(ctx, lerForm(dados));
  atualizar();
  return paraEstado(r);
}

export async function acaoLigarLink(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await ligarLink(ctx, { id: String(dados.get("id")), ativo: dados.get("ativo") === "1" });
  atualizar();
}

export async function acaoExcluirLink(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await excluirLink(ctx, String(dados.get("id")));
  atualizar();
}
