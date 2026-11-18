"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type EstadoForm, lerCamposPersonalizados, lerForm, paraEstado } from "@/app/_acoes";
import type { Resultado } from "@/lib/resultado";
import { sessaoAtual } from "@/server/auth/sessao";
import { salvarValoresDeCampos } from "@/server/crm/campos";
import { adicionarNota, excluirContato, salvarContato } from "@/server/crm/contatos";
import { excluirEmpresa, salvarEmpresa } from "@/server/crm/empresas";
import { excluirNegocio, fecharNegocio, moverNegocio, salvarNegocio } from "@/server/crm/negocios";
import { concluirTarefa, excluirTarefa, salvarTarefa } from "@/server/crm/tarefas";

// Ações de servidor das telas de trabalho. Cada uma: pega a sessão (o espaço vem dela, nunca do formulário),
// chama a função de server/crm e devolve EstadoForm. Validação e permissão moram em server/crm.

type Entidade = "contato" | "empresa" | "negocio";

async function comCampos(
  entidade: Entidade,
  r: Resultado<{ id: string }>,
  dados: FormData,
): Promise<Resultado<{ id: string }>> {
  if (!r.ok) return r;
  const valores = lerCamposPersonalizados(dados);
  if (Object.keys(valores).length === 0) return r;
  const { ctx } = await sessaoAtual();
  const campos = await salvarValoresDeCampos(ctx, { entidade, id: r.data.id, valores });
  return campos.ok ? r : campos;
}

export async function acaoSalvarContato(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await comCampos("contato", await salvarContato(ctx, f), dados);
  if (r.ok && !f.id) redirect(`/contatos/${r.data.id}`);
  revalidatePath("/contatos");
  return paraEstado(r);
}

export async function acaoSalvarEmpresa(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await comCampos("empresa", await salvarEmpresa(ctx, f), dados);
  if (r.ok && !f.id) redirect(`/empresas/${r.data.id}`);
  revalidatePath("/empresas");
  return paraEstado(r);
}

export async function acaoSalvarNegocio(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await comCampos("negocio", await salvarNegocio(ctx, f), dados);
  revalidatePath("/negocios");
  if (r.ok && !f.id && f.voltar === "quadro") return paraEstado(r);
  if (r.ok && !f.id) redirect(`/negocios/${r.data.id}`);
  return paraEstado(r);
}

/** Chamada pelo kanban ao soltar um cartão (sem formulário). */
export async function acaoMoverNegocio(entrada: {
  id: string;
  etapaId: string;
  indice?: number;
}): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await moverNegocio(ctx, entrada);
  revalidatePath("/negocios");
  return paraEstado(r);
}

export async function acaoFecharNegocio(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await fecharNegocio(ctx, f);
  revalidatePath(`/negocios/${f.id}`);
  revalidatePath("/negocios");
  return paraEstado(r);
}

export async function acaoMoverPelaPagina(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await moverNegocio(ctx, { id: f.id, etapaId: f.etapaId });
  revalidatePath(`/negocios/${f.id}`);
  return paraEstado(r);
}

export async function acaoNota(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await adicionarNota(ctx, f);
  if (f.caminho?.startsWith("/")) revalidatePath(f.caminho);
  return paraEstado(r);
}

export async function acaoSalvarTarefa(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await salvarTarefa(ctx, f);
  revalidatePath("/tarefas");
  if (f.caminho?.startsWith("/")) revalidatePath(f.caminho);
  return paraEstado(r);
}

export async function acaoConcluirTarefa(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await concluirTarefa(ctx, { id: String(dados.get("id")), concluida: dados.get("concluida") === "1" });
  revalidatePath("/tarefas");
  const caminho = String(dados.get("caminho") ?? "");
  if (caminho.startsWith("/")) revalidatePath(caminho);
}

export async function acaoExcluir(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  const tipo = String(dados.get("tipo"));
  const id = String(dados.get("id"));
  const excluir = {
    contato: excluirContato,
    empresa: excluirEmpresa,
    negocio: excluirNegocio,
    tarefa: excluirTarefa,
  }[tipo];
  if (!excluir) return;
  const r = await excluir(ctx, id);
  const destino =
    { contato: "/contatos", empresa: "/empresas", negocio: "/negocios", tarefa: "/tarefas" }[tipo] ??
    "/painel";
  if (r.ok && tipo !== "tarefa") redirect(destino);
  revalidatePath(destino);
}
