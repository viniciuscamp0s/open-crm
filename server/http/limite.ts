import "server-only";

// Limite de requisições por chave, em memória (janela de 1 minuto). Vale por instância: com várias
// instâncias o limite efetivo multiplica, o que basta para conter abuso e erro de integração em laço.

type Janela = { inicio: number; total: number };
const janelas = new Map<string, Janela>();
const MINUTO = 60_000;

export function dentroDoLimite(chave: string, porMinuto: number, agora: number = Date.now()): boolean {
  const j = janelas.get(chave);
  if (!j || agora - j.inicio >= MINUTO) {
    janelas.set(chave, { inicio: agora, total: 1 });
    if (janelas.size > 10_000) {
      for (const [k, v] of janelas) if (agora - v.inicio >= MINUTO) janelas.delete(k);
    }
    return true;
  }
  j.total++;
  return j.total <= porMinuto;
}

export function zerarLimitesParaTestes(): void {
  janelas.clear();
}
