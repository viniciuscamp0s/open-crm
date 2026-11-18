import type { ErroResultado, Resultado } from "@/lib/resultado";

// Peças comuns das ações de servidor das telas (os arquivos actions.ts de cada página).

export type EstadoForm = { ok?: boolean; erro?: ErroResultado; dados?: unknown };

/** Resultado de uma função de servidor → estado do formulário. */
export function paraEstado<T>(r: Resultado<T>): EstadoForm {
  return r.ok ? { ok: true, dados: r.data } : { erro: r.error };
}

/** FormData → objeto simples. Campos repetidos ficam com o último valor; arquivos são ignorados. */
export function lerForm(dados: FormData): Record<string, string> {
  const saida: Record<string, string> = {};
  for (const [chave, valor] of dados.entries()) if (typeof valor === "string") saida[chave] = valor;
  return saida;
}

/** Valores de campos personalizados chegam como "campo:<chave>". */
export function lerCamposPersonalizados(dados: FormData): Record<string, string | boolean> {
  const valores: Record<string, string | boolean> = {};
  for (const [chave, valor] of dados.entries()) {
    if (chave.startsWith("campo:") && typeof valor === "string") valores[chave.slice(6)] = valor;
  }
  for (const chave of dados.getAll("__simnao").map(String)) {
    valores[chave] = dados.get(`campo:${chave}`) === "on";
  }
  return valores;
}
