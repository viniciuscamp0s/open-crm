// Marca de quem instala (nome, logo, cor), configurável na tela. Puro: validação e a cor do texto que fica
// legível sobre a cor escolhida.

export type Marca = { nome: string; cor: string; logo: string | null };

export const MARCA_PADRAO: Marca = { nome: "OPEN-CRM", cor: "#2563eb", logo: null };
export const LOGO_BYTES_MAXIMOS = 256 * 1024;
const LOGO_DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

export function corValida(cor: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(cor);
}

/** Aceita só PNG, JPG ou WEBP em data URL (SVG fica de fora: pode carregar script). */
export function logoValida(logo: string): boolean {
  if (!LOGO_DATA_URL.test(logo)) return false;
  const base64 = logo.slice(logo.indexOf(",") + 1);
  return Math.floor((base64.length * 3) / 4) <= LOGO_BYTES_MAXIMOS;
}

function luminancia(cor: string): number {
  const canais = [1, 3, 5].map((i) => Number.parseInt(cor.slice(i, i + 2), 16) / 255);
  const [r, g, b] = canais.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contraste(a: string, b: string): number {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x) as [number, number];
  return (claro + 0.05) / (escuro + 0.05);
}

/** Branco ou quase-preto, o que tiver mais contraste com a cor da marca. */
export function corDoTextoSobre(cor: string): string {
  return contraste(cor, "#ffffff") >= contraste(cor, "#111827") ? "#ffffff" : "#111827";
}

export function lerMarca(valor: unknown): Marca {
  const v = (valor ?? {}) as Partial<Marca>;
  return {
    nome: typeof v.nome === "string" && v.nome.trim() ? v.nome.trim().slice(0, 60) : MARCA_PADRAO.nome,
    cor: typeof v.cor === "string" && corValida(v.cor) ? v.cor.toLowerCase() : MARCA_PADRAO.cor,
    logo: typeof v.logo === "string" && logoValida(v.logo) ? v.logo : null,
  };
}
