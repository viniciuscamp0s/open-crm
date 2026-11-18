"use server";

import { revalidatePath } from "next/cache";
import { type EstadoForm, lerForm, paraEstado } from "@/app/_acoes";
import { cancelarConvite, criarConvite } from "@/server/auth/convites";
import { sessaoAtual } from "@/server/auth/sessao";
import { criarCampo, definirObrigatorioNaEtapa, editarCampo } from "@/server/crm/campos";
import { excluirEtapa, excluirFunil, reordenarEtapas, salvarEtapa, salvarFunil } from "@/server/crm/funis";
import { criarEspaco, mudarPapel, removerMembro, renomearEspaco } from "@/server/espacos";
import { salvarMarca } from "@/server/instalacao";

// Ações das telas de configuração. Permissão confere em server/ (papel do espaço ou dono da instalação).

export async function acaoMarca(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { usuario } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await salvarMarca(usuario.id, {
    nome: f.nome,
    cor: f.cor,
    logo: f.logo || null,
    removerLogo: f.removerLogo === "on",
  });
  revalidatePath("/", "layout");
  return paraEstado(r);
}

export async function acaoRenomearEspaco(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await renomearEspaco(ctx, String(dados.get("nome") ?? ""));
  revalidatePath("/", "layout");
  return paraEstado(r);
}

export async function acaoCriarEspaco(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { usuario } = await sessaoAtual();
  const r = await criarEspaco(usuario.id, String(dados.get("nome") ?? ""));
  revalidatePath("/", "layout");
  return paraEstado(r);
}

export async function acaoConvidar(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await criarConvite(ctx, { papel: dados.get("papel") });
  revalidatePath("/config");
  return paraEstado(r);
}

export async function acaoCancelarConvite(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await cancelarConvite(ctx, String(dados.get("id")));
  revalidatePath("/config");
}

export async function acaoMudarPapel(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await mudarPapel(ctx, lerForm(dados));
  revalidatePath("/config");
  return paraEstado(r);
}

export async function acaoRemoverMembro(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await removerMembro(ctx, String(dados.get("userId")));
  revalidatePath("/config");
}

export async function acaoSalvarFunil(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await salvarFunil(ctx, { id: f.id, nome: f.nome, padrao: f.padrao === "on" });
  revalidatePath("/config/funis");
  return paraEstado(r);
}

export async function acaoExcluirFunil(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await excluirFunil(ctx, String(dados.get("id")));
  revalidatePath("/config/funis");
  return paraEstado(r);
}

export async function acaoSalvarEtapa(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await salvarEtapa(ctx, lerForm(dados));
  revalidatePath("/config/funis");
  return paraEstado(r);
}

export async function acaoExcluirEtapa(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await excluirEtapa(ctx, lerForm(dados));
  revalidatePath("/config/funis");
  return paraEstado(r);
}

/** Sobe ou desce uma etapa uma posição. */
export async function acaoMoverEtapa(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  const ordem = String(dados.get("ordem") ?? "")
    .split(",")
    .filter(Boolean);
  const id = String(dados.get("id"));
  const i = ordem.indexOf(id);
  const j = dados.get("direcao") === "cima" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ordem.length) return;
  [ordem[i], ordem[j]] = [ordem[j] as string, ordem[i] as string];
  await reordenarEtapas(ctx, { funilId: String(dados.get("funilId")), etapaIds: ordem });
  revalidatePath("/config/funis");
}

export async function acaoCriarCampo(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const r = await criarCampo(ctx, lerForm(dados));
  revalidatePath("/config/campos");
  return paraEstado(r);
}

export async function acaoEditarCampo(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await editarCampo(ctx, {
    id: f.id,
    rotulo: f.rotulo,
    opcoesNovas: f.opcoesNovas,
    arquivado: f.arquivado === "on",
  });
  revalidatePath("/config/campos");
  return paraEstado(r);
}

export async function acaoObrigatorio(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await definirObrigatorioNaEtapa(ctx, {
    campoId: dados.get("campoId"),
    etapaId: dados.get("etapaId"),
    obrigatorio: dados.get("obrigatorio") === "1",
  });
  revalidatePath("/config/campos");
}
