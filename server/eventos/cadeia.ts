import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

// Cadeia de automações em curso (trava contra laço, docs/automacoes.md). Quando uma automação age, ela roda
// dentro de rodarNaCadeia; todo evento emitido por essa ação (etapa mudou, etiqueta...) leva a cadeia junto,
// sem precisar passar parâmetro por cada função do CRM.

const armazem = new AsyncLocalStorage<string[]>();

export function rodarNaCadeia<T>(cadeia: string[], fn: () => Promise<T>): Promise<T> {
  return armazem.run(cadeia, fn);
}

export function cadeiaAtual(): string[] {
  return armazem.getStore() ?? [];
}
