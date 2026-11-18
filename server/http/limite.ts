import "server-only";

// Limite de requisições por chave, em memória (janela de 1 minuto). Vale por instância: com várias
// instâncias o limite efetivo multiplica, o que basta para conter abuso e erro de integração em laço.

type Janela = { inicio: number; total: number };
const janelas = new Map<string, Janela>();
const MINUTO = 60_000;
const TETO_DE_CHAVES = 10_000;
let ultimaLimpeza = 0;
/** Um balde por limite (porMinuto), fora do mapa principal: são poucos e nunca enchem. */
const excesso = new Map<number, Janela>();

function contarExcesso(porMinuto: number, agora: number): boolean {
  const j = excesso.get(porMinuto);
  if (!j || agora - j.inicio >= MINUTO) {
    excesso.set(porMinuto, { inicio: agora, total: 1 });
    return true;
  }
  j.total++;
  return j.total <= porMinuto;
}

export function dentroDoLimite(chave: string, porMinuto: number, agora: number = Date.now()): boolean {
  const j = janelas.get(chave);
  if (!j || agora - j.inicio >= MINUTO) {
    janelas.set(chave, { inicio: agora, total: 1 });
    if (janelas.size > TETO_DE_CHAVES && agora - ultimaLimpeza >= 1_000) {
      ultimaLimpeza = agora;
      for (const [k, v] of janelas) if (agora - v.inicio >= MINUTO) janelas.delete(k);
    }
    // Ainda cheio depois da limpeza (enxurrada de chaves novas): a chave nova não entra no mapa e conta num
    // balde comum de excesso. Os contadores ativos nunca são descartados (descartar zeraria o limite de quem ataca).
    if (janelas.size > TETO_DE_CHAVES) {
      janelas.delete(chave);
      return contarExcesso(porMinuto, agora);
    }
    return true;
  }
  j.total++;
  return j.total <= porMinuto;
}

export function zerarLimitesParaTestes(): void {
  janelas.clear();
  excesso.clear();
  ultimaLimpeza = 0;
}
