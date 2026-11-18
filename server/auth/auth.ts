import "server-only";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "@/server/db/index";

type GlobalComAuth = typeof globalThis & { __openCrmAuth?: ReturnType<typeof criarAuth> };

// Tentativas de login por IP: 10 a cada 15 minutos, contadas no banco (reiniciar não zera).
export const TENTATIVAS_DE_LOGIN = 10;
export const JANELA_DO_LOGIN_S = 15 * 60;

// Só o loopback é proxy confiável: o x-forwarded-for é lido da direita para a esquerda até o primeiro
// endereço fora da lista. Atrás de um proxy reverso seu, acrescente o endereço dele em OPEN_CRM_PROXIES.
export function proxiesConfiaveis(): string[] {
  const extras = (process.env.OPEN_CRM_PROXIES ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return ["127.0.0.1/32", "::1/128", ...extras];
}

export function segredoDoAuth(): string {
  const segredo = process.env.BETTER_AUTH_SECRET;
  if (segredo && segredo.length >= 32) return segredo;
  if (process.env.NODE_ENV === "production") {
    throw new Error("BETTER_AUTH_SECRET ausente ou curto (veja docs/erros.md, segredo_auth_curto)");
  }
  return "open-crm-desenvolvimento-nao-use-em-producao-0000";
}

function criarAuth() {
  return betterAuth({
    appName: "OPEN-CRM",
    baseURL: process.env.APP_URL || "http://localhost:3000",
    secret: segredoDoAuth(),
    database: { db: getDb(), type: "postgres" },
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: true,
      // Ninguém se cadastra sozinho: contas nascem no primeiro acesso ou por convite (server/auth/contas.ts).
      disableSignUp: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    advanced: {
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"], trustedProxies: proxiesConfiaveis() },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 10,
      max: 100,
      customRules: { "/sign-in/email": { window: JANELA_DO_LOGIN_S, max: TENTATIVAS_DE_LOGIN } },
    },
    plugins: process.env.VITEST ? [] : [nextCookies()],
  });
}

export function getAuth(): ReturnType<typeof criarAuth> {
  const global = globalThis as GlobalComAuth;
  global.__openCrmAuth ??= criarAuth();
  return global.__openCrmAuth;
}

export function reiniciarAuthParaTestes(): void {
  (globalThis as GlobalComAuth).__openCrmAuth = undefined;
}
