import "server-only";
import { sql } from "kysely";
import { diaLocal, FUSO_PADRAO } from "@/lib/agenda";
import {
  calcularPainel,
  DIAS_PARADO_PADRAO,
  lerPeriodo,
  type NumerosPainel,
  type PeriodoDias,
} from "@/lib/painel";
import { ok, type Resultado } from "@/lib/resultado";
import { type Ctx, rodar } from "./base";

// Painel do funil: abertos, valor, conversão, ticket médio, parados e previstos para fechar.
// As somas saem do banco (uma consulta por bloco); as contas derivadas, de lib/painel.ts.

export type EtapaNoPainel = {
  id: string;
  nome: string;
  cor: string;
  quantidade: number;
  somaCentavos: number;
};
export type Painel = {
  numeros: NumerosPainel;
  etapas: EtapaNoPainel[];
  periodoDias: PeriodoDias;
  funilId: string | null;
};

export function carregarPainel(
  ctx: Ctx,
  entrada: { periodo?: unknown; funilId?: string | null },
  agora: Date = new Date(),
): Promise<Resultado<Painel>> {
  return rodar(ctx, "trabalhar", "painel.carregar", async (trx) => {
    const ws = ctx.workspaceId;
    const periodoDias = lerPeriodo(entrada.periodo);
    const desde = new Date(agora.getTime() - periodoDias * 86_400_000);
    const fuso = process.env.OPEN_CRM_FUSO || FUSO_PADRAO;
    const hoje = diaLocal(agora, fuso);
    const ate = diaLocal(new Date(agora.getTime() + 30 * 86_400_000), fuso);
    const funilId = entrada.funilId ?? null;
    const doFunil = funilId ? sql`and n.funil_id = ${funilId}` : sql``;

    const abertos = await sql<{
      quantidade: number;
      valor: number;
      ponderado: number;
      parados: number;
      prev_qtd: number;
      prev_valor: number;
    }>`
      select count(*)::int as quantidade,
             coalesce(sum(n.valor_centavos), 0)::bigint as valor,
             coalesce(sum(round(n.valor_centavos * e.probabilidade / 100.0)), 0)::bigint as ponderado,
             count(*) filter (
               where n.etapa_desde < ${agora}::timestamptz - make_interval(days => coalesce(e.prazo_dias, ${DIAS_PARADO_PADRAO}))
             )::int as parados,
             count(*) filter (where n.previsao_fechamento between ${hoje}::date and ${ate}::date)::int as prev_qtd,
             coalesce(sum(n.valor_centavos) filter (where n.previsao_fechamento between ${hoje}::date and ${ate}::date), 0)::bigint as prev_valor
      from negocios n
      join etapas e on e.workspace_id = n.workspace_id and e.id = n.etapa_id
      where n.workspace_id = ${ws} and n.status = 'aberto' ${doFunil}
    `.execute(trx);

    const fechados = await sql<{ ganhos: number; valor_ganho: number; perdidos: number }>`
      select count(*) filter (where n.status = 'ganho')::int as ganhos,
             coalesce(sum(n.valor_centavos) filter (where n.status = 'ganho'), 0)::bigint as valor_ganho,
             count(*) filter (where n.status = 'perdido')::int as perdidos
      from negocios n
      where n.workspace_id = ${ws} and n.status <> 'aberto' and n.fechado_em >= ${desde} ${doFunil}
    `.execute(trx);

    const porEtapa = await sql<{ id: string; nome: string; cor: string; quantidade: number; soma: number }>`
      select e.id, e.nome, e.cor, count(n.id)::int as quantidade, coalesce(sum(n.valor_centavos), 0)::bigint as soma
      from etapas e
      join funis f on f.workspace_id = e.workspace_id and f.id = e.funil_id
      left join negocios n on n.workspace_id = e.workspace_id and n.etapa_id = e.id and n.status = 'aberto'
      where e.workspace_id = ${ws} and ${funilId ? sql`e.funil_id = ${funilId}` : sql`f.padrao`}
      group by e.id, e.nome, e.cor, e.posicao
      order by e.posicao
    `.execute(trx);

    const a = abertos.rows[0];
    const f = fechados.rows[0];
    const numeros = calcularPainel({
      abertos: Number(a?.quantidade ?? 0),
      valorAbertoCentavos: Number(a?.valor ?? 0),
      valorPonderadoCentavos: Number(a?.ponderado ?? 0),
      parados: Number(a?.parados ?? 0),
      previstosQuantidade: Number(a?.prev_qtd ?? 0),
      previstosValorCentavos: Number(a?.prev_valor ?? 0),
      ganhosNoPeriodo: Number(f?.ganhos ?? 0),
      valorGanhoCentavos: Number(f?.valor_ganho ?? 0),
      perdidosNoPeriodo: Number(f?.perdidos ?? 0),
    });
    const etapas = porEtapa.rows.map((r) => ({
      id: r.id,
      nome: r.nome,
      cor: r.cor,
      quantidade: Number(r.quantidade),
      somaCentavos: Number(r.soma),
    }));
    return ok({ numeros, etapas, periodoDias, funilId });
  });
}
