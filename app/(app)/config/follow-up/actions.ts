"use server";

import { revalidatePath } from "next/cache";
import { type EstadoForm, lerForm, paraEstado } from "@/app/_acoes";
import { lerNutricao, lerPassos } from "@/lib/follow-up/textos";
import { falha } from "@/lib/resultado";
import { sessaoAtual } from "@/server/auth/sessao";
import { salvarConfigFollowUp } from "@/server/follow-up/config";

export async function acaoSalvarFollowUp(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const linhas = dados.getAll("texto").map((texto, i) => ({
    espera: String(dados.getAll("espera")[i] ?? ""),
    unidade: String(dados.getAll("unidade")[i] ?? ""),
    texto: String(texto),
  }));
  const passos = lerPassos(linhas);
  if (!passos.ok) return paraEstado(falha("passos_invalidos", [`texto-${passos.linha}`]));
  const r = await salvarConfigFollowUp(ctx, {
    ligado: f.ligado === "on",
    modo: f.modo,
    numeroTeste: f.numeroTeste,
    passos: passos.passos,
    nutricaoLigada: f.nutricaoLigada === "on",
    nutricao: lerNutricao(f.nutricao ?? ""),
  });
  revalidatePath("/config/follow-up");
  return paraEstado(r);
}
