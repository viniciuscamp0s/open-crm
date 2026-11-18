"use server";

import { APIError } from "better-auth/api";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { type EstadoForm, lerForm } from "@/app/_acoes";
import { ipDoVisitante } from "@/lib/ip";
import { falha } from "@/lib/resultado";
import { getAuth, proxiesConfiaveis } from "@/server/auth/auth";
import { aceitarConvite, aceitarConviteComContaNova } from "@/server/auth/convites";
import { loginPermitido } from "@/server/auth/limite-login";
import { realizarPrimeiroAcesso } from "@/server/auth/primeiro-acesso";
import { COOKIE_ESPACO, usuarioAtual } from "@/server/auth/sessao";
import { log } from "@/server/log";

const erro = (codigo: Parameters<typeof falha>[0], campos?: string[]): EstadoForm => {
  const r = falha(codigo, campos);
  return r.ok ? {} : { erro: r.error };
};

/** Só caminho interno: "/negocios" sim, "//site.com" e "https://..." não (evita redirecionamento aberto). */
function destinoSeguro(voltar: string | undefined): string {
  return voltar && /^\/(?!\/)[\w\-/?=&.%]*$/.test(voltar) ? voltar : "/painel";
}

async function entrarCom(email: string, senha: string): Promise<EstadoForm | null> {
  try {
    const h = await headers();
    const ip = ipDoVisitante(h.get("x-forwarded-for"), proxiesConfiaveis());
    if (!(await loginPermitido(email, ip))) return erro("muitas_tentativas");
    await getAuth().api.signInEmail({ body: { email, password: senha }, headers: h });
    return null;
  } catch (e) {
    if (e instanceof APIError)
      return erro(e.status === "TOO_MANY_REQUESTS" ? "muitas_tentativas" : "login_invalido");
    log.erro("entrar", "falha_no_login", e);
    return erro("falha_interna");
  }
}

async function escolherEspaco(workspaceId: string): Promise<void> {
  (await cookies()).set(COOKIE_ESPACO, workspaceId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
}

export async function entrar(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const f = lerForm(dados);
  if (!f.email || !f.senha) return erro("dados_invalidos", [!f.email ? "email" : "senha"]);
  const problema = await entrarCom(f.email.trim().toLowerCase(), f.senha);
  if (problema) return problema;
  redirect(destinoSeguro(f.voltar));
}

export async function sair(): Promise<void> {
  try {
    await getAuth().api.signOut({ headers: await headers() });
  } catch (e) {
    log.aviso("sair", "falha_ao_sair", { motivo: e instanceof Error ? e.message : String(e) });
  }
  redirect("/entrar");
}

export async function primeiroAcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const f = lerForm(dados);
  let r: Awaited<ReturnType<typeof realizarPrimeiroAcesso>>;
  try {
    r = await realizarPrimeiroAcesso(f);
  } catch (e) {
    log.erro("primeiro-acesso", "falhou", e);
    return erro("falha_interna");
  }
  if (!r.ok) return { erro: r.error };
  const problema = await entrarCom(f.email?.trim().toLowerCase() ?? "", f.senha ?? "");
  if (problema) return problema;
  await escolherEspaco(r.data.workspaceId);
  redirect("/painel");
}

export async function aceitarComContaNova(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const f = lerForm(dados);
  const r = await aceitarConviteComContaNova(f.token ?? "", f);
  if (!r.ok) return { erro: r.error };
  const problema = await entrarCom(f.email?.trim().toLowerCase() ?? "", f.senha ?? "");
  if (problema) return problema;
  await escolherEspaco(r.data.workspaceId);
  redirect("/painel");
}

export async function aceitarLogado(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const usuario = await usuarioAtual();
  if (!usuario) return erro("nao_autenticado");
  const r = await aceitarConvite(String(dados.get("token") ?? ""), usuario.id);
  if (!r.ok) return { erro: r.error };
  await escolherEspaco(r.data.workspaceId);
  redirect("/painel");
}

export async function trocarEspaco(dados: FormData): Promise<void> {
  const id = String(dados.get("espaco") ?? "");
  if (/^[0-9a-f-]{36}$/i.test(id)) await escolherEspaco(id); // a sessão confere se a pessoa é membro
  redirect("/painel");
}
