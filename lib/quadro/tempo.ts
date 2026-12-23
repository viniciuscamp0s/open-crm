import { diaLocal, FUSO_PADRAO } from "@/lib/agenda";

// Tempo curto para o cartão e a lista: cabe em pouco espaço e se lê de relance.

/** Hoje: "14:05". Outro dia: "03/12". Outro ano: "03/12/25". */
export function horaCurta(data: Date, agora: Date, fuso: string = FUSO_PADRAO): string {
  const [ano, mes, dia] = diaLocal(data, fuso).split("-") as [string, string, string];
  if (diaLocal(agora, fuso) === `${ano}-${mes}-${dia}`)
    return new Intl.DateTimeFormat("pt-BR", { timeZone: fuso, hour: "2-digit", minute: "2-digit" }).format(
      data,
    );
  return diaLocal(agora, fuso).startsWith(ano) ? `${dia}/${mes}` : `${dia}/${mes}/${ano.slice(2)}`;
}

/** "agora", "há 12 min", "há 3 h", "há 5 dias". */
export function haQuanto(desde: Date, agora: Date): string {
  const minutos = Math.floor((agora.getTime() - desde.getTime()) / 60_000);
  if (minutos < 1) return "agora";
  if (minutos < 60) return `há ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.floor(horas / 24);
  return dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}

/** "Maria Souza" → "MS"; "Ana" → "A". */
export function iniciais(nome: string): string {
  const partes = nome.split(/\s+/).filter((p) => /^\p{L}/u.test(p));
  const letras = [partes[0], partes.length > 1 ? partes.at(-1) : undefined].map((p) => p?.[0] ?? "").join("");
  return letras.toUpperCase() || "?";
}
