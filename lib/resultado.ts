import { type CodigoErro, mensagemDe } from "./erros";

// Retorno de toda função de servidor que pode falhar por motivo esperado. Erro esperado não é exceção:
// quem chama decide pelo `ok`. Exceção fica para o inesperado, que vira `falha_interna` na borda.

export type ErroResultado = { code: CodigoErro; message: string; campos?: string[] };
export type Resultado<T> = { ok: true; data: T } | { ok: false; error: ErroResultado };

export function ok<T>(data: T): Resultado<T> {
  return { ok: true, data };
}

export function falha<T = never>(code: CodigoErro, campos?: string[]): Resultado<T> {
  return { ok: false, error: { code, message: mensagemDe(code), ...(campos?.length ? { campos } : {}) } };
}
