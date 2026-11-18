import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { getDb } from "@/server/db/index";

// Limite de tentativas de login da tela (Server Action). O limitador do better-auth só roda nas rotas HTTP
// dele (/api/auth/*), não em getAuth().api.signInEmail, então a tela conta por conta própria: no banco (sobrevive
// a reinício e vale entre instâncias), na mesma tabela "rateLimit", com prefixo próprio para não colidir.

export const TENTATIVAS_POR_EMAIL = 10;
export const TENTATIVAS_POR_IP = 30;
export const JANELA_LOGIN_S = 15 * 60;

/** Conta uma tentativa na chave e diz se ela ainda está dentro do limite (janela fixa, atômica). */
export async function consumirTentativa(
  chave: string,
  maximo: number,
  janelaS: number,
  agoraMs: number = Date.now(),
): Promise<boolean> {
  const corte = agoraMs - janelaS * 1000;
  const r = await sql<{ count: number }>`
    insert into "rateLimit" ("id", "key", "count", "lastRequest")
    values (${randomUUID()}, ${chave}, 1, ${agoraMs})
    on conflict ("key") do update set
      "count" = case when "rateLimit"."lastRequest" < ${corte} then 1 else "rateLimit"."count" + 1 end,
      "lastRequest" = case when "rateLimit"."lastRequest" < ${corte} then ${agoraMs} else "rateLimit"."lastRequest" end
    returning "count"`.execute(getDb());
  return Number(r.rows[0]?.count ?? Number.POSITIVE_INFINITY) <= maximo;
}

/** Login pela tela: até 10 tentativas por e-mail e 30 por IP a cada 15 minutos. */
export async function loginPermitido(
  email: string,
  ip: string | null,
  agoraMs: number = Date.now(),
): Promise<boolean> {
  const porEmail = await consumirTentativa(
    `acao-login:email:${email}`,
    TENTATIVAS_POR_EMAIL,
    JANELA_LOGIN_S,
    agoraMs,
  );
  const porIp = ip
    ? await consumirTentativa(`acao-login:ip:${ip}`, TENTATIVAS_POR_IP, JANELA_LOGIN_S, agoraMs)
    : true;
  return porEmail && porIp;
}
