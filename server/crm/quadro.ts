import "server-only";
import { sql } from "kysely";
import { z } from "zod";
import { diaLocal, diasEntre } from "@/lib/agenda";
import { DIAS_PARADO_PADRAO } from "@/lib/painel";
import { FILTROS_VAZIOS, type FiltrosDoQuadro } from "@/lib/quadro/filtros";
import { falha, ok, type Resultado } from "@/lib/resultado";
import type { Trx } from "@/server/db/contexto";
import type { Etapa } from "@/server/db/tipos";
import { analisar, type Ctx, rodar } from "./base";
import { valoresDosContatos } from "./contatos";
import { uuid } from "./esquemas";
import {
  COM_A_IA,
  condicoes,
  ESPERANDO,
  filtrosDoQuadro,
  fusoDaInstalacao,
  JUNCOES,
  ULTIMA_DO_CONTATO,
} from "./filtro-do-quadro";
import { type FunilComEtapas, lerFunis } from "./funis";

// O kanban de um funil. Cada coluna traz os primeiros CARTOES_POR_COLUNA cartões, cortados no banco; total e
// soma são contados sobre todos os que passam no filtro. O resto chega por carregarMaisCartoes.

export const CARTOES_POR_COLUNA = 30;

export type Cursor = { posicao: number; id: string };
export type ConversaDoCartao = {
  id: string;
  previa: string | null;
  deQuem: "contato" | "nos";
  em: Date | null;
  naoLidas: number;
  atendimento: "ia" | "equipe";
  esperando: boolean;
};
export type Cartao = {
  id: string;
  titulo: string;
  valor_centavos: number;
  posicao: number;
  contatoId: string | null;
  contato_nome: string | null;
  telefone: string | null;
  etiquetas: string[];
  empresa_nome: string | null;
  responsavel_nome: string | null;
  previsao_fechamento: string | null;
  diasNaEtapa: number;
  atrasado: boolean;
  conversa: ConversaDoCartao | null;
};
export type Coluna = {
  etapa: Etapa;
  total: number;
  somaCentavos: number;
  cartoes: Cartao[];
  proximo: Cursor | null;
};
export type Quadro = {
  funis: FunilComEtapas[];
  funilId: string;
  colunas: Coluna[];
  opcoes: { etiquetas: string[]; origens: string[] };
};

type LinhaDoCartao = {
  id: string;
  etapa_id: string;
  titulo: string;
  valor_centavos: number;
  posicao: number;
  etapa_desde: Date | string;
  prazo_dias: number | null;
  previsao_fechamento: string | null;
  contato_id: string | null;
  contato_nome: string | null;
  telefone: string | null;
  etiquetas: string[] | null;
  empresa_nome: string | null;
  responsavel_nome: string | null;
  conversa_id: string | null;
  ultima_previa: string | null;
  ultima_mensagem_em: Date | string | null;
  nao_lidas: number | null;
  com_ia: boolean;
  do_contato: boolean;
  esperando: boolean;
};

function paraCartao(l: LinhaDoCartao, agora: Date): Cartao {
  const fuso = fusoDaInstalacao();
  const dias = Math.max(0, diasEntre(diaLocal(new Date(l.etapa_desde), fuso), diaLocal(agora, fuso)));
  return {
    id: l.id,
    titulo: l.titulo,
    valor_centavos: l.valor_centavos,
    posicao: l.posicao,
    contatoId: l.contato_id,
    contato_nome: l.contato_nome,
    telefone: l.telefone,
    etiquetas: l.etiquetas ?? [],
    empresa_nome: l.empresa_nome,
    responsavel_nome: l.responsavel_nome,
    previsao_fechamento: l.previsao_fechamento,
    diasNaEtapa: dias,
    atrasado: dias > (l.prazo_dias ?? DIAS_PARADO_PADRAO),
    conversa: l.conversa_id
      ? {
          id: l.conversa_id,
          previa: l.ultima_previa,
          deQuem: l.do_contato ? "contato" : "nos",
          em: l.ultima_mensagem_em ? new Date(l.ultima_mensagem_em) : null,
          naoLidas: l.nao_lidas ?? 0,
          atendimento: l.com_ia ? "ia" : "equipe",
          esperando: l.esperando,
        }
      : null,
  };
}

/** Os próximos cartões de cada etapa pedida, um a mais que a página para saber se há mais. */
async function lerCartoes(
  trx: Trx,
  ws: string,
  funilId: string,
  etapaIds: string[],
  filtros: FiltrosDoQuadro,
  agora: Date,
  cursor: Cursor | null,
): Promise<LinhaDoCartao[]> {
  const depois = cursor
    ? sql`and (n.posicao, n.id) > (${cursor.posicao}::double precision, ${cursor.id}::uuid)`
    : sql``;
  const { rows } = await sql<LinhaDoCartao>`
    select x.* from unnest(${etapaIds}::uuid[]) as alvo (etapa_id)
    cross join lateral (
      select n.id, n.etapa_id, n.titulo, n.valor_centavos, n.posicao, n.etapa_desde, n.previsao_fechamento,
             et.prazo_dias, n.contato_id, c.nome as contato_nome, c.telefone, c.etiquetas,
             e.nome as empresa_nome, u.name as responsavel_nome,
             v.id as conversa_id, v.ultima_previa, v.ultima_mensagem_em, v.nao_lidas,
             coalesce(${COM_A_IA}, false) as com_ia, ${ULTIMA_DO_CONTATO} as do_contato, coalesce(${ESPERANDO}, false) as esperando
      from negocios n ${JUNCOES}
      left join empresas e on e.workspace_id = n.workspace_id and e.id = n.empresa_id
      left join "user" u on u.id = n.responsavel_id
      where ${condicoes(ws, funilId, filtros, agora)} and n.status = 'aberto' and n.etapa_id = alvo.etapa_id ${depois}
      order by n.posicao, n.id
      limit ${CARTOES_POR_COLUNA + 1}
    ) x
    order by x.posicao, x.id`.execute(trx);
  return rows;
}

function pagina(linhas: LinhaDoCartao[], agora: Date): { cartoes: Cartao[]; proximo: Cursor | null } {
  const cartoes = linhas.slice(0, CARTOES_POR_COLUNA).map((l) => paraCartao(l, agora));
  const ultimo = cartoes.at(-1);
  return {
    cartoes,
    proximo: linhas.length > CARTOES_POR_COLUNA && ultimo ? { posicao: ultimo.posicao, id: ultimo.id } : null,
  };
}

export function carregarQuadro(
  ctx: Ctx,
  funilId: string | null,
  { filtros = FILTROS_VAZIOS, agora = new Date() }: { filtros?: FiltrosDoQuadro; agora?: Date } = {},
): Promise<Resultado<Quadro>> {
  return rodar(ctx, "trabalhar", "negocios.quadro", async (trx) => {
    const ws = ctx.workspaceId;
    const funis = await lerFunis(trx, ws);
    const funil = funis.find((f) => f.id === funilId) ?? funis.find((f) => f.padrao) ?? funis[0];
    if (!funil) return falha("nao_encontrado");
    const totais = await sql<{ etapa_id: string; total: number; soma: number }>`
      select n.etapa_id, count(*) as total, coalesce(sum(n.valor_centavos), 0) as soma
      from negocios n ${JUNCOES}
      where ${condicoes(ws, funil.id, filtros, agora)} and n.status = 'aberto'
      group by n.etapa_id`.execute(trx);
    const linhas = await lerCartoes(
      trx,
      ws,
      funil.id,
      funil.etapas.map((e) => e.id),
      filtros,
      agora,
      null,
    );
    const colunas = funil.etapas.map((etapa): Coluna => {
      const t = totais.rows.find((x) => x.etapa_id === etapa.id);
      return {
        etapa,
        total: Number(t?.total ?? 0),
        somaCentavos: Number(t?.soma ?? 0),
        ...pagina(
          linhas.filter((l) => l.etapa_id === etapa.id),
          agora,
        ),
      };
    });
    return ok({ funis, funilId: funil.id, colunas, opcoes: await valoresDosContatos(trx, ws) });
  });
}

const pedidoDeMais = z.object({
  etapaId: uuid,
  cursor: z.object({ posicao: z.number(), id: uuid }),
  filtros: filtrosDoQuadro,
});

export function carregarMaisCartoes(
  ctx: Ctx,
  entrada: unknown,
  agora: Date = new Date(),
): Promise<Resultado<{ cartoes: Cartao[]; proximo: Cursor | null }>> {
  return rodar(ctx, "trabalhar", "negocios.mais", async (trx) => {
    const v = analisar(pedidoDeMais, entrada);
    if (!v.ok) return v.resultado;
    const etapa = await trx
      .selectFrom("etapas")
      .select(["id", "funil_id"])
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.etapaId)
      .executeTakeFirst();
    if (!etapa) return falha("nao_encontrado");
    const { filtros, cursor } = v.data;
    return ok(
      pagina(
        await lerCartoes(trx, ctx.workspaceId, etapa.funil_id, [etapa.id], filtros, agora, cursor),
        agora,
      ),
    );
  });
}
