"use server";

import { revalidatePath } from "next/cache";
import { type EstadoForm, lerForm, paraEstado } from "@/app/_acoes";
import { sessaoAtual } from "@/server/auth/sessao";
import {
  assinarPaginaNoApp,
  atualizarPagina,
  criarPagina,
  excluirPagina,
  ligarPagina,
  soltarFreio,
  trocarToken,
} from "@/server/meta/paginas";

const atualizar = () => revalidatePath("/config/meta");

export async function acaoCriarPagina(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await criarPagina(ctx, lerForm(dados));
  atualizar();
  return paraEstado(r);
}

export async function acaoAtualizarPagina(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await atualizarPagina(ctx, {
    id: f.id,
    nome: f.nome,
    etapaId: f.etapaId,
    abrir: f.abrir === "on",
    abertura: dados.getAll("abertura").map(String),
  });
  atualizar();
  return paraEstado(r);
}

export async function acaoLigarPagina(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await ligarPagina(ctx, { id: String(dados.get("id")), ligado: dados.get("ligado") === "1" });
  atualizar();
  return paraEstado(r);
}

export async function acaoTrocarToken(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await trocarToken(ctx, { id: String(dados.get("id")), token: String(dados.get("token") ?? "") });
  atualizar();
  return paraEstado(r);
}

export async function acaoAssinarPagina(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await assinarPaginaNoApp(ctx, dados.get("id"));
  atualizar();
  return paraEstado(r);
}

export async function acaoSoltarFreio(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await soltarFreio(ctx, dados.get("id"));
  atualizar();
  return paraEstado(r);
}

export async function acaoExcluirPagina(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await excluirPagina(ctx, dados.get("id"));
  atualizar();
  return paraEstado(r);
}
