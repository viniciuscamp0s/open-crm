// Janela de horário de toda mensagem automática que sai sem o contato ter escrito (follow-up e nutrição):
// segunda a sexta das 08h às 18h, sábado das 09h às 12h, nunca domingo, no fuso da instalação
// (OPEN_CRM_FUSO, padrão America/Sao_Paulo). Fora da janela, a mensagem espera o próximo horário permitido.
// Puro: o relógio e o fuso entram por parâmetro. A resposta do SDR a quem escreveu não passa por aqui.

export type Faixa = { inicioMin: number; fimMin: number };

/** Faixa permitida por dia da semana (0 = domingo). Fim exclusivo: 18:00 já está fora. */
export const JANELA: Record<number, Faixa | null> = {
  0: null,
  1: { inicioMin: 8 * 60, fimMin: 18 * 60 },
  2: { inicioMin: 8 * 60, fimMin: 18 * 60 },
  3: { inicioMin: 8 * 60, fimMin: 18 * 60 },
  4: { inicioMin: 8 * 60, fimMin: 18 * 60 },
  5: { inicioMin: 8 * 60, fimMin: 18 * 60 },
  6: { inicioMin: 9 * 60, fimMin: 12 * 60 },
};

type Local = { ano: number; mes: number; dia: number; hora: number; minuto: number; diaSemana: number };

const SEMANA: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const formatadores = new Map<string, Intl.DateTimeFormat>();

function formatador(fuso: string): Intl.DateTimeFormat {
  let f = formatadores.get(fuso);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: fuso,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      weekday: "short",
    });
    formatadores.set(fuso, f);
  }
  return f;
}

function local(instante: Date, fuso: string): Local & { segundo: number } {
  const p: Record<string, string> = {};
  for (const parte of formatador(fuso).formatToParts(instante)) p[parte.type] = parte.value;
  return {
    ano: Number(p.year),
    mes: Number(p.month),
    dia: Number(p.day),
    hora: Number(p.hour),
    minuto: Number(p.minute),
    segundo: Number(p.second),
    diaSemana: SEMANA[p.weekday ?? ""] ?? 0,
  };
}

/** Diferença entre o relógio local e o UTC naquele instante, em ms. */
function deslocamento(instante: Date, fuso: string): number {
  const l = local(instante, fuso);
  const comoUtc = Date.UTC(l.ano, l.mes - 1, l.dia, l.hora, l.minuto, l.segundo);
  return comoUtc - Math.floor(instante.getTime() / 1000) * 1000;
}

/** Hora local (data do calendário + minutos do dia) → instante UTC, acertando o deslocamento duas vezes. */
function deLocal(ano: number, mes: number, dia: number, minutos: number, fuso: string): Date {
  const base = Date.UTC(ano, mes - 1, dia, Math.floor(minutos / 60), minutos % 60);
  let palpite = new Date(base - deslocamento(new Date(base), fuso));
  palpite = new Date(base - deslocamento(palpite, fuso));
  return palpite;
}

export function dentroDaJanela(instante: Date, fuso: string, janela = JANELA): boolean {
  const l = local(instante, fuso);
  const faixa = janela[l.diaSemana];
  const minutos = l.hora * 60 + l.minuto;
  return !!faixa && minutos >= faixa.inicioMin && minutos < faixa.fimMin;
}

/** O próprio instante, se estiver na janela; senão, o começo da próxima faixa permitida. */
export function proximoHorarioPermitido(instante: Date, fuso: string, janela = JANELA): Date {
  if (dentroDaJanela(instante, fuso, janela)) return instante;
  const hoje = local(instante, fuso);
  const minutosAgora = hoje.hora * 60 + hoje.minuto;
  for (let d = 0; d <= 7; d++) {
    // Data do calendário d dias depois (meio-dia UTC evita virar o dia por causa do fuso).
    const dia = new Date(Date.UTC(hoje.ano, hoje.mes - 1, hoje.dia + d, 12));
    const faixa = janela[dia.getUTCDay()];
    if (!faixa) continue;
    if (d === 0 && minutosAgora >= faixa.inicioMin) continue; // hoje já passou (ou está depois do fim)
    return deLocal(dia.getUTCFullYear(), dia.getUTCMonth() + 1, dia.getUTCDate(), faixa.inicioMin, fuso);
  }
  throw new Error("janela_sem_horario"); // impossível com a JANELA acima; protege contra edição errada
}
