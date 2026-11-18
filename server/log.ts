import "server-only";
import { redigir } from "@/lib/redigir";

// Log de uma linha JSON por evento: { ts, nivel, escopo, msg, requestId?, ...campos }.
// Campos com nome de segredo são trocados por "[redigido]" (lib/redigir.ts). Texto montado à mão não é
// limpo: nunca coloque segredo, senha ou dado pessoal dentro de `msg`.

export type Nivel = "debug" | "info" | "aviso" | "erro";
const ORDEM: Record<Nivel, number> = { debug: 10, info: 20, aviso: 30, erro: 40 };

function nivelMinimo(): number {
  const configurado = process.env.LOG_NIVEL as Nivel | undefined;
  return ORDEM[configurado ?? "info"] ?? ORDEM.info;
}

function escrever(nivel: Nivel, escopo: string, msg: string, campos?: Record<string, unknown>): void {
  if (ORDEM[nivel] < nivelMinimo()) return;
  const linha = JSON.stringify({
    ts: new Date().toISOString(),
    nivel,
    escopo,
    msg,
    ...redigir(campos ?? {}),
  });
  if (nivel === "erro" || nivel === "aviso") process.stderr.write(`${linha}\n`);
  else process.stdout.write(`${linha}\n`);
}

/** Erro com pilha completa e contexto. Nunca passa a mensagem do banco para a tela, só para o log. */
function detalharErro(erro: unknown): Record<string, unknown> {
  if (erro instanceof Error) {
    const codigo = (erro as { code?: unknown }).code;
    return { erro: { nome: erro.name, mensagem: erro.message, codigo, pilha: erro.stack } };
  }
  return { erro: { mensagem: String(erro) } };
}

export const log = {
  debug: (escopo: string, msg: string, campos?: Record<string, unknown>) =>
    escrever("debug", escopo, msg, campos),
  info: (escopo: string, msg: string, campos?: Record<string, unknown>) =>
    escrever("info", escopo, msg, campos),
  aviso: (escopo: string, msg: string, campos?: Record<string, unknown>) =>
    escrever("aviso", escopo, msg, campos),
  erro: (escopo: string, msg: string, erro: unknown, campos?: Record<string, unknown>) =>
    escrever("erro", escopo, msg, { ...campos, ...detalharErro(erro) }),
};
