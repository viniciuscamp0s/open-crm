import "server-only";
import { z } from "zod";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { sistema } from "@/server/db/contexto";
import { getAuth } from "./auth";

// Criação de conta pelo servidor (o cadastro público do better-auth fica desligado). Usada só pelo primeiro
// acesso e pelo aceite de convite, que já conferiram a permissão antes de chegar aqui.

export const dadosConta = z.object({
  nome: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  senha: z.string().min(8).max(128),
});
export type DadosConta = z.infer<typeof dadosConta>;

export async function emailEmUso(email: string): Promise<boolean> {
  const linha = await sistema()
    .selectFrom("user")
    .select("id")
    .where("email", "=", email.trim().toLowerCase())
    .executeTakeFirst();
  return !!linha;
}

export async function criarConta(dados: DadosConta): Promise<Resultado<{ userId: string }>> {
  if (await emailEmUso(dados.email)) return falha("email_em_uso");
  const contexto = await getAuth().$context;
  const usuario = await contexto.internalAdapter.createUser(
    { email: dados.email, name: dados.nome, emailVerified: true },
    { method: "admin" },
  );
  await contexto.internalAdapter.linkAccount({
    userId: usuario.id,
    providerId: "credential",
    accountId: usuario.id,
    password: await contexto.password.hash(dados.senha),
  });
  return ok({ userId: usuario.id });
}

/** Desfaz uma conta recém-criada quando o passo seguinte falhou (as sessões e o vínculo caem em cascata). */
export async function apagarConta(userId: string): Promise<void> {
  await sistema().deleteFrom("user").where("id", "=", userId).execute();
}
