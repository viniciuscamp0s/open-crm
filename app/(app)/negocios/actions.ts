"use server";

import { type EstadoForm, paraEstado } from "@/app/_acoes";
import type { FiltrosDoQuadro } from "@/lib/quadro/filtros";
import { sessaoAtual } from "@/server/auth/sessao";
import { definirEtiquetas, opcoesDeContato } from "@/server/crm/contatos";
import { moverNegocio } from "@/server/crm/negocios";
import type { Cursor } from "@/server/crm/quadro";
import { carregarMaisCartoes } from "@/server/crm/quadro";

export async function acaoMoverNegocio(entrada: {
  id: string;
  etapaId: string;
  depoisDe?: string | null;
}): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  return paraEstado(await moverNegocio(ctx, entrada));
}

export async function acaoCarregarMaisCartoes(entrada: {
  etapaId: string;
  cursor: Cursor;
  filtros: FiltrosDoQuadro;
}) {
  const { ctx } = await sessaoAtual();
  return carregarMaisCartoes(ctx, entrada);
}

export async function acaoDefinirEtiquetas(contatoId: string, etiquetas: string[]): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  return paraEstado(await definirEtiquetas(ctx, { contatoId, etiquetas }));
}

export async function acaoBuscarContatos(termo: string) {
  const { ctx } = await sessaoAtual();
  return opcoesDeContato(ctx, termo);
}
