// Datas no fuso de quem usa o CRM (padrão America/Sao_Paulo, OPEN_CRM_FUSO). O banco guarda UTC; a tela
// mostra e recebe hora local. Tudo puro: o "agora" sempre entra por parâmetro.

export const FUSO_PADRAO = "America/Sao_Paulo";

export type Balde = "atrasadas" | "hoje" | "proximas" | "sem_prazo" | "concluidas";

function partes(data: Date, fuso: string): Record<string, string> {
  const formato = new Intl.DateTimeFormat("en-CA", {
    timeZone: fuso,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  return Object.fromEntries(formato.formatToParts(data).map((p) => [p.type, p.value]));
}

/** "AAAA-MM-DD" do dia local. */
export function diaLocal(data: Date, fuso: string = FUSO_PADRAO): string {
  const p = partes(data, fuso);
  return `${p.year}-${p.month}-${p.day}`;
}

/** "AAAA-MM-DDTHH:mm" local, para um <input type="datetime-local">. */
export function paraCampoDataHora(data: Date | null, fuso: string = FUSO_PADRAO): string {
  if (!data) return "";
  const p = partes(data, fuso);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

function deslocamentoMs(data: Date, fuso: string): number {
  const p = partes(data, fuso);
  const comoUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return comoUtc - Math.floor(data.getTime() / 1000) * 1000;
}

/** "AAAA-MM-DDTHH:mm" digitado no fuso local → instante UTC. null se o texto não é uma data-hora. */
export function deCampoDataHora(texto: string, fuso: string = FUSO_PADRAO): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(texto.trim());
  if (!m) return null;
  const comoUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  if (Number.isNaN(comoUtc)) return null;
  // Duas passadas acertam a hora mesmo perto de uma troca de horário de verão.
  let instante = comoUtc - deslocamentoMs(new Date(comoUtc), fuso);
  instante = comoUtc - deslocamentoMs(new Date(instante), fuso);
  return new Date(instante);
}

export function baldeDaTarefa(
  tarefa: { vence_em: Date | string | null; concluida_em: Date | string | null },
  agora: Date,
  fuso: string = FUSO_PADRAO,
): Balde {
  if (tarefa.concluida_em) return "concluidas";
  if (!tarefa.vence_em) return "sem_prazo";
  const vence = new Date(tarefa.vence_em);
  if (vence.getTime() < agora.getTime()) return "atrasadas";
  return diaLocal(vence, fuso) === diaLocal(agora, fuso) ? "hoje" : "proximas";
}

/** "18/11 14:30" no fuso local. */
export function formatarDataHora(data: Date | string | null, fuso: string = FUSO_PADRAO): string {
  if (!data) return "";
  const p = partes(new Date(data), fuso);
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

export function formatarData(dia: string | null): string {
  if (!dia) return "";
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a}`;
}

/** Dias inteiros entre dois dias locais "AAAA-MM-DD" (b - a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
