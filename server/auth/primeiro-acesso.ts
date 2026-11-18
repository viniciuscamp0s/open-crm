import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { sistema } from "@/server/db/contexto";
import { criarEspacoComDono } from "@/server/espacos";
import { gravarChave } from "@/server/instalacao";
import { segredoDoAuth } from "./auth";
import { apagarConta, criarConta, dadosConta } from "./contas";

// Primeiro acesso: enquanto não existe conta nenhuma, a tela /primeiro-acesso cria o dono da instalação.
// Para ninguém de fora chegar antes, ela pede a chave impressa no log do servidor (derivada do
// BETTER_AUTH_SECRET, então só quem vê o log ou o .env tem). A reivindicação é atômica: duas abas ao
// mesmo tempo, só uma cria; e se algo falhar depois, a porta volta a abrir.

export function chavePrimeiroAcesso(segredo: string = segredoDoAuth()): string {
  const hex = createHmac("sha256", segredo)
    .update("open-crm:primeiro-acesso")
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
  return hex.match(/.{4}/g)?.join("-") ?? hex;
}

export function chaveConfere(digitada: string, segredo: string = segredoDoAuth()): boolean {
  const limpa = (s: string) => Buffer.from(s.replace(/[^0-9a-f]/gi, "").toUpperCase());
  const a = limpa(digitada);
  const b = limpa(chavePrimeiroAcesso(segredo));
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function portaAberta(): Promise<boolean> {
  const db = sistema();
  const usada = await db
    .selectFrom("instalacao")
    .select("chave")
    .where("chave", "=", "primeiro_acesso")
    .executeTakeFirst();
  if (usada) return false;
  const alguem = await db.selectFrom("user").select("id").limit(1).executeTakeFirst();
  return !alguem;
}

const pedido = dadosConta.extend({
  chave: z.string().trim().min(1).max(40),
  nomeEspaco: z.string().trim().min(1).max(120),
});

export async function realizarPrimeiroAcesso(
  entrada: unknown,
): Promise<Resultado<{ userId: string; workspaceId: string }>> {
  const v = pedido.safeParse(entrada);
  if (!v.success)
    return falha(
      "dados_invalidos",
      v.error.issues.map((i) => String(i.path[0])),
    );
  if (!(await portaAberta())) return falha("primeiro_acesso_fechado");
  if (!chaveConfere(v.data.chave)) return falha("chave_primeiro_acesso_invalida");

  const reivindicada = await sistema()
    .insertInto("instalacao")
    .values({ chave: "primeiro_acesso", valor: JSON.stringify({ em: new Date().toISOString() }) })
    .onConflict((oc) => oc.column("chave").doNothing())
    .returning("chave")
    .executeTakeFirst();
  if (!reivindicada) return falha("primeiro_acesso_fechado");

  let userId: string | null = null;
  try {
    const conta = await criarConta(v.data);
    if (!conta.ok) throw new Error(conta.error.code);
    userId = conta.data.userId;
    const workspaceId = await criarEspacoComDono(userId, v.data.nomeEspaco);
    await gravarChave("dono_instalacao", { userId });
    await gravarChave("primeiro_acesso", { em: new Date().toISOString(), userId });
    return ok({ userId, workspaceId });
  } catch (erro) {
    if (userId) await apagarConta(userId);
    await sistema().deleteFrom("instalacao").where("chave", "=", "primeiro_acesso").execute();
    throw erro;
  }
}

/** Chamado no boot: com a porta aberta, imprime a chave no log (é o único lugar onde ela aparece). */
export async function anunciarPrimeiroAcesso(): Promise<void> {
  if (!(await portaAberta())) return;
  const url = `${process.env.APP_URL || "http://localhost:3000"}/primeiro-acesso`;
  process.stdout.write(
    `\n==============================================================\n` +
      ` OPEN-CRM: primeiro acesso aberto\n Abra ${url}\n Chave do primeiro acesso: ${chavePrimeiroAcesso()}\n` +
      ` Esta porta fecha assim que a primeira conta for criada.\n` +
      `==============================================================\n\n`,
  );
}
