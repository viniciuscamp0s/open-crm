"use server";

import { type EstadoForm, paraEstado } from "@/app/_acoes";
import { sessaoAtual } from "@/server/auth/sessao";
import { versaoDoEspaco } from "@/server/versao";
import {
  abrirConversa,
  type CursorDaCaixa,
  controlarConversa,
  enviarComoEquipe,
  type FiltroDaCaixa,
  listarConversas,
  mensagensAnteriores,
  sincronizarConversa,
} from "@/server/whatsapp/conversas";

// Ações da caixa de entrada. Permissão e validação ficam em server/whatsapp/conversas.ts.

export async function acaoEnviarMensagem(conversaId: string, texto: string): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  return paraEstado(await enviarComoEquipe(ctx, { conversaId, texto }));
}

export async function acaoControlarConversa(conversaId: string, acao: string): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  return paraEstado(await controlarConversa(ctx, { conversaId, acao }));
}

export async function acaoAbrirConversa(conversaId: string) {
  const { ctx } = await sessaoAtual();
  return abrirConversa(ctx, conversaId);
}

export async function acaoListarConversas(entrada: {
  busca?: string;
  filtro?: FiltroDaCaixa;
  etapaId?: string | null;
  etiqueta?: string | null;
  cursor?: CursorDaCaixa | null;
}) {
  const { ctx } = await sessaoAtual();
  return listarConversas(ctx, entrada);
}

export async function acaoMensagensAnteriores(conversaId: string, antesDe: string) {
  const { ctx } = await sessaoAtual();
  return mensagensAnteriores(ctx, { conversaId, antesDe });
}

export async function acaoSincronizarConversa(conversaId: string, versao: string) {
  const { ctx } = await sessaoAtual();
  return sincronizarConversa(ctx, { conversaId, versao });
}

export async function acaoVersao() {
  const { ctx } = await sessaoAtual();
  return versaoDoEspaco(ctx);
}
