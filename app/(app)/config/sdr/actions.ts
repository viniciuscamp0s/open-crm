"use server";

import { revalidatePath } from "next/cache";
import { type EstadoForm, lerForm, paraEstado } from "@/app/_acoes";
import { pode } from "@/lib/papeis";
import { falha } from "@/lib/resultado";
import { sessaoAtual } from "@/server/auth/sessao";
import {
  adicionarDocumento,
  adicionarFaq,
  excluirItemBase,
  lerTextoDoPdf,
  salvarConfigSdr,
  TETO_PDF_BYTES,
} from "@/server/sdr/config";

export async function acaoSalvarSdr(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await salvarConfigSdr(ctx, {
    ligado: f.ligado === "on",
    modo: f.modo,
    numerosTeste: f.numerosTeste,
    provedor: f.provedor,
    modelo: f.modelo,
    chave: f.chave,
    nomeAtendente: f.nomeAtendente,
    prompt: f.prompt,
    tetoTokensDia: f.tetoTokensDia,
    perguntas: f.perguntas,
  });
  revalidatePath("/config/sdr");
  return paraEstado(r);
}

export async function acaoAdicionarFaq(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  const f = lerForm(dados);
  const r = await adicionarFaq(ctx, { pergunta: f.pergunta, resposta: f.resposta });
  revalidatePath("/config/sdr");
  return paraEstado(r);
}

export async function acaoAdicionarPdf(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ctx } = await sessaoAtual();
  // Papel antes de abrir o arquivo: quem não configura não faz o servidor ler PDF à toa.
  if (!pode(ctx.papel, "configurar")) return paraEstado(falha("sem_permissao"));
  const arquivo = dados.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return paraEstado(falha("pdf_invalido", ["arquivo"]));
  if (arquivo.size > TETO_PDF_BYTES) return paraEstado(falha("arquivo_grande", ["arquivo"]));
  const texto = await lerTextoDoPdf(new Uint8Array(await arquivo.arrayBuffer()));
  const r = await adicionarDocumento(ctx, arquivo.name.replace(/\.pdf$/i, ""), texto);
  revalidatePath("/config/sdr");
  return paraEstado(r);
}

export async function acaoExcluirItem(dados: FormData): Promise<void> {
  const { ctx } = await sessaoAtual();
  await excluirItemBase(ctx, dados.get("id"));
  revalidatePath("/config/sdr");
}
