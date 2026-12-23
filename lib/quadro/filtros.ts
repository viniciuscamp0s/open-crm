import { lerEtiquetas } from "@/lib/automacoes/etiquetas";

export type Situacao = "parados" | "nao_lidas" | "esperando";

export type FiltrosDoQuadro = {
  busca: string;
  responsavel: string | null;
  etiquetas: string[];
  origem: string | null;
  atendimento: "ia" | "equipe" | "sem_conversa" | null;
  situacoes: Situacao[];
  periodo: 7 | 30 | 90 | null;
};

export const FILTROS_VAZIOS: FiltrosDoQuadro = {
  busca: "",
  responsavel: null,
  etiquetas: [],
  origem: null,
  atendimento: null,
  situacoes: [],
  periodo: null,
};

const SITUACOES: Situacao[] = ["parados", "nao_lidas", "esperando"];
const ATENDIMENTOS = ["ia", "equipe", "sem_conversa"] as const;

function unico(valor: string | string[] | undefined, maximo: number): string | null {
  if (typeof valor !== "string") return null;
  const limpo = valor.trim();
  return limpo ? limpo.slice(0, maximo) : null;
}

function varios(valor: string | string[] | undefined): string[] {
  return Array.isArray(valor) ? valor : typeof valor === "string" ? [valor] : [];
}

export function lerFiltros(sp: Record<string, string | string[] | undefined>): FiltrosDoQuadro {
  const atendimento = unico(sp.atendimento, 20);
  const periodo = unico(sp.periodo, 3);
  return {
    busca: unico(sp.busca, 100) ?? "",
    responsavel: unico(sp.responsavel, 100),
    etiquetas: [...new Set(varios(sp.etiqueta).flatMap((e) => lerEtiquetas([e])))].slice(0, 10),
    origem: unico(sp.origem, 100),
    atendimento: ATENDIMENTOS.includes(atendimento as (typeof ATENDIMENTOS)[number])
      ? (atendimento as FiltrosDoQuadro["atendimento"])
      : null,
    situacoes: [...new Set(varios(sp.situacao))].filter((s): s is Situacao =>
      SITUACOES.includes(s as Situacao),
    ),
    periodo:
      periodo === "7" || periodo === "30" || periodo === "90" ? (Number(periodo) as 7 | 30 | 90) : null,
  };
}

export function filtrosParaQuery(filtros: FiltrosDoQuadro): URLSearchParams {
  const query = new URLSearchParams();
  if (filtros.busca) query.set("busca", filtros.busca);
  if (filtros.responsavel) query.set("responsavel", filtros.responsavel);
  for (const etiqueta of filtros.etiquetas) query.append("etiqueta", etiqueta);
  if (filtros.origem) query.set("origem", filtros.origem);
  if (filtros.atendimento) query.set("atendimento", filtros.atendimento);
  for (const situacao of filtros.situacoes) query.append("situacao", situacao);
  if (filtros.periodo) query.set("periodo", String(filtros.periodo));
  return query;
}

export function quantosFiltros(filtros: FiltrosDoQuadro): number {
  return [
    filtros.busca,
    filtros.responsavel,
    filtros.etiquetas.length,
    filtros.origem,
    filtros.atendimento,
    filtros.situacoes.length,
    filtros.periodo,
  ].filter(Boolean).length;
}
