// IP do visitante para limite por minuto (link de entrada). O x-forwarded-for é lido da DIREITA para a
// esquerda, pulando os proxies confiáveis (loopback + OPEN_CRM_PROXIES): o primeiro endereço fora da lista é
// o do visitante. O que o visitante escreve no começo do cabeçalho nunca é usado. Mesma regra do login.

function ipv4(ip: string): number | null {
  const p = ip.split(".");
  if (p.length !== 4 || !p.every((x) => /^\d{1,3}$/.test(x) && Number(x) <= 255)) return null;
  return p.reduce((a, x) => a * 256 + Number(x), 0);
}

export function dentroDaFaixa(ip: string, faixa: string): boolean {
  const [base = "", bits] = faixa.split("/");
  const a = ipv4(ip);
  const b = ipv4(base);
  if (a === null || b === null) return ip.toLowerCase() === base.toLowerCase();
  const n = bits === undefined ? 32 : Number(bits);
  if (!(n >= 0 && n <= 32)) return false;
  const mascara = n === 0 ? 0 : 2 ** 32 - 2 ** (32 - n);
  return (a & mascara) >>> 0 === (b & mascara) >>> 0;
}

export function ipDoVisitante(xff: string | null, confiaveis: string[]): string | null {
  const cadeia = (xff ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (let i = cadeia.length - 1; i >= 0; i--) {
    const ip = cadeia[i] ?? "";
    if (!confiaveis.some((f) => dentroDaFaixa(ip, f))) return ip;
  }
  return null;
}
