import "server-only";
import { sql } from "kysely";
import { FILTROS_VAZIOS, type FiltrosDoQuadro } from "@/lib/quadro/filtros";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { type Ctx, rodar } from "./base";
import { condicoes, ESPERANDO, JUNCOES } from "./filtro-do-quadro";

// A saúde do funil, em cima do Kanban: quantos estão em cada etapa, até onde os negócios chegaram, onde se
// perdem e quem espera a equipe. Mesmos filtros do quadro.

export type EtapaDaSaude = {
  id: string;
  nome: string;
  cor: string;
  agora: number;
  chegaram: number;
  perdidos: number;
};
export type SaudeDoFunil = {
  total: number;
  etapas: EtapaDaSaude[];
  ganhos: number;
  perdidos: number;
  valorAbertoCentavos: number;
  valorGanhoCentavos: number;
  motivos: { motivo: string; quantos: number }[];
  espera: { quantos: number; maisAntigo: { conversaId: string; nome: string; desde: Date } | null };
};

type Grupo = {
  etapa_id: string;
  status: "aberto" | "ganho" | "perdido";
  alcance: number;
  quantos: number;
  soma: number;
};

export function carregarSaude(
  ctx: Ctx,
  funilId: string,
  { filtros = FILTROS_VAZIOS, agora = new Date() }: { filtros?: FiltrosDoQuadro; agora?: Date } = {},
): Promise<Resultado<SaudeDoFunil>> {
  return rodar(ctx, "trabalhar", "negocios.saude", async (trx) => {
    const ws = ctx.workspaceId;
    const etapas = await trx
      .selectFrom("etapas")
      .select(["id", "nome", "cor", "posicao"])
      .where("workspace_id", "=", ws)
      .where("funil_id", "=", funilId)
      .orderBy("posicao")
      .orderBy("id")
      .execute();
    if (etapas.length === 0) return falha("nao_encontrado");
    const filtro = condicoes(ws, funilId, filtros, agora);
    // "alcance" = a etapa mais adiantada por onde o negócio já passou, mesmo que tenha voltado depois.
    const grupos = await sql<Grupo>`
      with alcance as (
        select l.negocio_id, max(e.posicao) as posicao
        from linha_do_tempo l
        join etapas e on e.workspace_id = l.workspace_id and e.funil_id = ${funilId}
          and e.id::text in (l.dados ->> 'de', l.dados ->> 'para')
        where l.workspace_id = ${ws} and l.tipo = 'etapa_mudou' and l.negocio_id is not null
        group by l.negocio_id
      )
      select n.etapa_id, n.status, greatest(et.posicao, a.posicao) as alcance,
             count(*) as quantos, sum(n.valor_centavos) as soma
      from negocios n ${JUNCOES}
      left join alcance a on a.negocio_id = n.id
      where ${filtro}
      group by 1, 2, 3`.execute(trx);
    const motivos = await sql<{ motivo: string; quantos: number }>`
      select min(trim(n.motivo_perda)) as motivo, count(*) as quantos
      from negocios n ${JUNCOES}
      where ${filtro} and n.status = 'perdido'
      group by open_crm_normalizar_busca(n.motivo_perda)
      order by quantos desc, motivo limit 5`.execute(trx);
    const espera = await sql<{ id: string; nome: string; desde: Date | string; quantos: number }>`
      select v.id, c.nome, v.ultima_entrada_em as desde, count(*) over () as quantos
      from (select distinct n.contato_id from negocios n ${JUNCOES} where ${filtro} and n.status = 'aberto' and ${ESPERANDO}) x
      join contatos c on c.workspace_id = ${ws} and c.id = x.contato_id
      join conversas v on v.workspace_id = ${ws} and v.contato_id = x.contato_id
      order by v.ultima_entrada_em, v.id limit 1`.execute(trx);

    const somar = (quais: (g: Grupo) => boolean, campo: "quantos" | "soma" = "quantos") =>
      grupos.rows.filter(quais).reduce((total, g) => total + Number(g[campo]), 0);
    const primeiro = espera.rows[0];
    return ok({
      total: somar(() => true),
      etapas: etapas.map((e) => ({
        id: e.id,
        nome: e.nome,
        cor: e.cor,
        agora: somar((g) => g.etapa_id === e.id && g.status === "aberto"),
        chegaram: somar((g) => g.status === "ganho" || g.alcance >= e.posicao),
        perdidos: somar((g) => g.etapa_id === e.id && g.status === "perdido"),
      })),
      ganhos: somar((g) => g.status === "ganho"),
      perdidos: somar((g) => g.status === "perdido"),
      valorAbertoCentavos: somar((g) => g.status === "aberto", "soma"),
      valorGanhoCentavos: somar((g) => g.status === "ganho", "soma"),
      motivos: motivos.rows.map((m) => ({ motivo: m.motivo, quantos: Number(m.quantos) })),
      espera: {
        quantos: Number(primeiro?.quantos ?? 0),
        maisAntigo: primeiro
          ? { conversaId: primeiro.id, nome: primeiro.nome, desde: new Date(primeiro.desde) }
          : null,
      },
    });
  });
}
