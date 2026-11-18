import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Ctx } from "@/server/crm/base";
import { type EspacoDoUsuario, espacosDoUsuario } from "@/server/espacos";
import { ehDonoDaInstalacao } from "@/server/instalacao";
import { getAuth } from "./auth";

// Quem está usando e em qual espaço. Tudo memorizado por requisição (React cache).
// O espaço ativo vem de um cookie, mas só vale se a pessoa for membro dele: o cookie nunca dá acesso.

export const COOKIE_ESPACO = "oc_espaco";

export type Usuario = { id: string; nome: string; email: string };

export const usuarioAtual = cache(async (): Promise<Usuario | null> => {
  const sessao = await getAuth().api.getSession({ headers: await headers() });
  if (!sessao) return null;
  return { id: sessao.user.id, nome: sessao.user.name, email: sessao.user.email };
});

export async function exigirUsuario(): Promise<Usuario> {
  const usuario = await usuarioAtual();
  if (!usuario) redirect("/entrar");
  return usuario;
}

export type Sessao = {
  usuario: Usuario;
  ctx: Ctx & { userId: string };
  espacos: EspacoDoUsuario[];
  espaco: EspacoDoUsuario;
  donoDaInstalacao: boolean;
};

export const sessaoAtual = cache(async (): Promise<Sessao> => {
  const usuario = await exigirUsuario();
  const espacos = await espacosDoUsuario(usuario.id);
  if (espacos.length === 0) redirect("/sem-espaco");
  const escolhido = (await cookies()).get(COOKIE_ESPACO)?.value;
  const espaco = espacos.find((e) => e.id === escolhido) ?? (espacos[0] as EspacoDoUsuario);
  const requestId = (await headers()).get("x-request-id") ?? undefined;
  return {
    usuario,
    espacos,
    espaco,
    donoDaInstalacao: await ehDonoDaInstalacao(usuario.id),
    ctx: { workspaceId: espaco.id, userId: usuario.id, papel: espaco.papel, requestId },
  };
});
