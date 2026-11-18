import "server-only";
import { diaLocal, diasEntre, FUSO_PADRAO } from "@/lib/agenda";
import { DIAS_PARADO_PADRAO } from "@/lib/painel";
import { falha, ok, type Resultado } from "@/lib/resultado";
import type { Etapa } from "@/server/db/tipos";
import { type Ctx, rodar } from "./base";
import { type FunilComEtapas, lerFunis } from "./funis";

// O kanban de um funil: colunas (etapas) com os negócios abertos, total e soma de cada coluna.

export const CARTOES_POR_COLUNA = 200;

export type Cartao = {
  id: string;
  titulo: string;
  valor_centavos: number;
  contato_nome: string | null;
  empresa_nome: string | null;
  responsavel_nome: string | null;
  previsao_fechamento: string | null;
  diasNaEtapa: number;
  atrasado: boolean;
};

export type Coluna = { etapa: Etapa; total: number; somaCentavos: number; cartoes: Cartao[] };
export type Quadro = { funis: FunilComEtapas[]; funilId: string; colunas: Coluna[] };

export function carregarQuadro(
  ctx: Ctx,
  funilId: string | null,
  agora: Date = new Date(),
): Promise<Resultado<Quadro>> {
  return rodar(ctx, "trabalhar", "negocios.quadro", async (trx) => {
    const ws = ctx.workspaceId;
    const funis = await lerFunis(trx, ws);
    const funil = funis.find((f) => f.id === funilId) ?? funis.find((f) => f.padrao) ?? funis[0];
    if (!funil) return falha("nao_encontrado");
    const totais = await trx
      .selectFrom("negocios")
      .select(["etapa_id"])
      .select((eb) => [
        eb.fn.countAll<number>().as("total"),
        eb.fn.coalesce(eb.fn.sum<number>("valor_centavos"), eb.lit(0)).as("soma"),
      ])
      .where("workspace_id", "=", ws)
      .where("funil_id", "=", funil.id)
      .where("status", "=", "aberto")
      .groupBy("etapa_id")
      .execute();
    const linhas = await trx
      .selectFrom("negocios as n")
      .leftJoin("contatos as c", (j) =>
        j.onRef("c.id", "=", "n.contato_id").onRef("c.workspace_id", "=", "n.workspace_id"),
      )
      .leftJoin("empresas as e", (j) =>
        j.onRef("e.id", "=", "n.empresa_id").onRef("e.workspace_id", "=", "n.workspace_id"),
      )
      .leftJoin("user as u", "u.id", "n.responsavel_id")
      .select([
        "n.id",
        "n.titulo",
        "n.valor_centavos",
        "n.etapa_id",
        "n.previsao_fechamento",
        "n.etapa_desde",
        "c.nome as contato_nome",
        "e.nome as empresa_nome",
        "u.name as responsavel_nome",
      ])
      .select((eb) =>
        eb.fn
          .agg<number>("row_number", [])
          .over((o) => o.partitionBy("n.etapa_id").orderBy("n.posicao").orderBy("n.id"))
          .as("ordem"),
      )
      .where("n.workspace_id", "=", ws)
      .where("n.funil_id", "=", funil.id)
      .where("n.status", "=", "aberto")
      .orderBy("n.posicao")
      .orderBy("n.id")
      .execute();
    const fuso = process.env.OPEN_CRM_FUSO || FUSO_PADRAO;
    const hoje = diaLocal(agora, fuso);
    const colunas = funil.etapas.map((etapa): Coluna => {
      const t = totais.find((x) => x.etapa_id === etapa.id);
      const prazo = etapa.prazo_dias ?? DIAS_PARADO_PADRAO;
      const cartoes = linhas
        .filter((l) => l.etapa_id === etapa.id && Number(l.ordem) <= CARTOES_POR_COLUNA)
        .map((l) => {
          const diasNaEtapa = Math.max(0, diasEntre(diaLocal(new Date(l.etapa_desde), fuso), hoje));
          return {
            id: l.id,
            titulo: l.titulo,
            valor_centavos: l.valor_centavos,
            contato_nome: l.contato_nome,
            empresa_nome: l.empresa_nome,
            responsavel_nome: l.responsavel_nome,
            previsao_fechamento: l.previsao_fechamento,
            diasNaEtapa,
            atrasado: diasNaEtapa > prazo,
          };
        });
      return { etapa, total: Number(t?.total ?? 0), somaCentavos: Number(t?.soma ?? 0), cartoes };
    });
    return ok({ funis, funilId: funil.id, colunas });
  });
}
