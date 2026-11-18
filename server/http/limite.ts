import "server-only";

// Limite de requisições por chave, em memória (janela de 1 minuto). Vale por instância: com várias
// instâncias o limite efetivo multiplica, o que basta para conter abuso e erro de integração em laço.

type Janela = { inicio: number; total: number };
const janelas = new Map<string, Janela>();
const MINUTO = 60_000;
const TETO_DE_CHAVES = 10_000;
let ultimaLimpeza = 0;

export function dentroDoLimite(chave: string, porMinuto: number, agora: number = Date.now()): boolean {
  const j = janelas.get(chave);
  if (!j || agora - j.inicio >= MINUTO) {
    janelas.set(chave, { inicio: agora, total: 1 });
    if (janelas.size > TETO_DE_CHAVES && agora - ultimaLimpeza >= 1_000) {
      ultimaLimpeza = agora;
      for (const [k, v] of janelas) if (agora - v.inicio >= MINUTO) janelas.delete(k);
    }
    // Ainda cheio depois da limpeza (enxurrada de chaves novas): descarta a mais antiga. A memória fica presa no
    // teto, e recusar chave nova deixaria quem inunda o mapa travar o limite de todo mundo.
    while (janelas.size > TETO_DE_CHAVES) {
      const maisAntiga = janelas.keys().next().value;
      if (maisAntiga === undefined) break;
      janelas.delete(maisAntiga);
    }
    return true;
  }
  j.total++;
  return j.total <= porMinuto;
}

export function zerarLimitesParaTestes(): void {
  janelas.clear();
  ultimaLimpeza = 0;
}
