import "server-only";
import { type RawBuilder, sql } from "kysely";
import { z } from "zod";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { contatoCasa } from "@/server/crm/busca";
import { uuid } from "@/server/crm/esquemas";
import { COM_A_IA, ESPERANDO, ULTIMA_DO_CONTATO } from "@/server/crm/filtro-do-quadro";
import type { Trx } from "@/server/db/contexto";
import type { AutorMensagem, StatusMensagem, TipoMensagem } from "@/server/db/tipos";

// Leitura da caixa de entrada: lista paginada com busca e filtros, conversa aberta e a sincronização barata
// que a tela usa para saber se mudou alguma coisa.

export type NegocioDaConversa = { id: string; etapaId: string; etapa: string; cor: string };
export type ItemDaCaixa = {
  id: string;
  contatoId: string;
  nome: string;
  telefone: string | null;
  previa: string | null;
  deQuem: "contato" | "nos";
  ultimaMensagemEm: Date | null;
  naoLidas: number;
  humano: boolean;
  pausado: boolean;
  saiu: boolean;
  esperando: boolean;
  etiquetas: string[];
  /** O negócio aberto mais recente do contato. */
  negocio: NegocioDaConversa | null;
};
export type CursorDaCaixa = { em: string | null; id: string };
export type FiltroDaCaixa = "todas" | "nao_lidas" | "equipe" | "ia" | "esperando";

export type MensagemNaTela = {
  id: string;
  direcao: "entrada" | "saida";
  autor: AutorMensagem;
  autorNome: string | null;
  tipo: TipoMensagem;
  texto: string | null;
  status: StatusMensagem;
  erro: string | null;
  criadoEm: Date;
};

export type ConversaAberta = ItemDaCaixa & {
  mensagens: MensagemNaTela[];
  temAnteriores: boolean;
  versao: string;
  followUp: { fase: string; proximoEm: Date | null; motivo: string | null } | null;
};

export const CONVERSAS_POR_PAGINA = 40;
export const MENSAGENS_POR_PAGINA = 60;

type LinhaDaCaixa = {
  id: string;
  contato_id: string;
  nome: string;
  telefone: string | null;
  etiquetas: string[];
  ultima_previa: string | null;
  ultima_mensagem_em: Date | string | null;
  cursor_em: string | null;
  nao_lidas: number;
  humano_desde: Date | null;
  sdr_pausado: boolean;
  saiu_em: Date | null;
  do_contato: boolean;
  esperando: boolean;
  negocio_id: string | null;
  etapa_id: string | null;
  etapa_nome: string | null;
  etapa_cor: string | null;
};

// O cursor leva a hora como texto: o Date do JavaScript perde os microssegundos e repetiria ou pularia linha.
const COLUNAS = sql`v.id, v.contato_id, c.nome, c.telefone, c.etiquetas, v.ultima_previa, v.ultima_mensagem_em,
  v.ultima_mensagem_em::text as cursor_em, v.nao_lidas, v.humano_desde, v.sdr_pausado, v.saiu_em,
  ${ULTIMA_DO_CONTATO} as do_contato, coalesce(${ESPERANDO}, false) as esperando,
  g.id as negocio_id, g.etapa_id, g.etapa_nome, g.etapa_cor`;

const ORIGEM = sql`conversas v
  join contatos c on c.workspace_id = v.workspace_id and c.id = v.contato_id
  left join sdr_config s on s.workspace_id = v.workspace_id
  left join lateral (
    select n.id, n.etapa_id, et.nome as etapa_nome, et.cor as etapa_cor
    from negocios n join etapas et on et.workspace_id = n.workspace_id and et.id = n.etapa_id
    where n.workspace_id = v.workspace_id and n.contato_id = v.contato_id and n.status = 'aberto'
    order by n.criado_em desc, n.id desc limit 1
  ) g on true`;

function paraItem(l: LinhaDaCaixa): ItemDaCaixa {
  return {
    id: l.id,
    contatoId: l.contato_id,
    nome: l.nome,
    telefone: l.telefone,
    previa: l.ultima_previa,
    deQuem: l.do_contato ? "contato" : "nos",
    ultimaMensagemEm: l.ultima_mensagem_em ? new Date(l.ultima_mensagem_em) : null,
    naoLidas: l.nao_lidas,
    humano: !!l.humano_desde,
    pausado: l.sdr_pausado,
    saiu: !!l.saiu_em,
    esperando: l.esperando,
    etiquetas: l.etiquetas,
    negocio:
      l.negocio_id && l.etapa_id
        ? { id: l.negocio_id, etapaId: l.etapa_id, etapa: l.etapa_nome ?? "", cor: l.etapa_cor ?? "" }
        : null,
  };
}

const pedidoDaLista = z.object({
  busca: z.string().max(100).optional().default(""),
  filtro: z.enum(["todas", "nao_lidas", "equipe", "ia", "esperando"]).optional().default("todas"),
  etapaId: uuid.nullable().optional(),
  etiqueta: z.string().max(40).nullable().optional(),
  cursor: z
    .object({ em: z.string().max(40).nullable(), id: uuid })
    .nullable()
    .optional(),
});

const POR_FILTRO: Record<Exclude<FiltroDaCaixa, "todas">, RawBuilder<unknown>> = {
  nao_lidas: sql`v.nao_lidas > 0`,
  ia: COM_A_IA,
  equipe: sql`not ${COM_A_IA}`,
  esperando: ESPERANDO,
};

export function listarConversas(
  ctx: Ctx,
  entrada: {
    busca?: string;
    filtro?: FiltroDaCaixa;
    etapaId?: string | null;
    etiqueta?: string | null;
    cursor?: CursorDaCaixa | null;
  } = {},
): Promise<Resultado<{ itens: ItemDaCaixa[]; proximo: CursorDaCaixa | null }>> {
  return rodar(ctx, "trabalhar", "conversas.listar", async (trx) => {
    const v = analisar(pedidoDaLista, entrada);
    if (!v.ok) return v.resultado;
    const { filtro, etapaId, etiqueta, cursor } = v.data;
    const busca = v.data.busca.trim();
    const partes = [sql`v.workspace_id = ${ctx.workspaceId}`];
    if (busca) partes.push(contatoCasa("v.contato_id", busca));
    if (filtro !== "todas") partes.push(sql`${POR_FILTRO[filtro]}`);
    if (etapaId) partes.push(sql`g.etapa_id = ${etapaId}`);
    if (etiqueta) partes.push(sql`${etiqueta} = any (c.etiquetas)`);
    if (cursor?.em)
      partes.push(sql`(v.ultima_mensagem_em is null
        or (v.ultima_mensagem_em, v.id) < (${cursor.em}::timestamptz, ${cursor.id}::uuid))`);
    else if (cursor) partes.push(sql`v.ultima_mensagem_em is null and v.id < ${cursor.id}::uuid`);
    const { rows } = await sql<LinhaDaCaixa>`
      select ${COLUNAS} from ${ORIGEM} where ${sql.join(partes, sql` and `)}
      order by v.ultima_mensagem_em desc nulls last, v.id desc
      limit ${CONVERSAS_POR_PAGINA + 1}`.execute(trx);
    const linhas = rows.slice(0, CONVERSAS_POR_PAGINA);
    const ultima = linhas.at(-1);
    return ok({
      itens: linhas.map(paraItem),
      proximo: rows.length > CONVERSAS_POR_PAGINA && ultima ? { em: ultima.cursor_em, id: ultima.id } : null,
    });
  });
}

/** Uma página de mensagens, da mais antiga para a mais nova; `antesDe` é a mais antiga que a tela já tem. */
async function lerMensagens(
  trx: Trx,
  ws: string,
  conversaId: string,
  antesDe: string | null,
): Promise<{ mensagens: MensagemNaTela[]; temAnteriores: boolean }> {
  let q = trx
    .selectFrom("mensagens as m")
    .leftJoin("user as u", "u.id", "m.autor_id")
    .select([
      "m.id",
      "m.direcao",
      "m.autor",
      "u.name as autor_nome",
      "m.tipo",
      "m.texto",
      "m.status",
      "m.erro",
      "m.criado_em",
    ])
    .where("m.workspace_id", "=", ws)
    .where("m.conversa_id", "=", conversaId);
  if (antesDe)
    q = q.where(sql<boolean>`(m.criado_em, m.id) < (
      select r.criado_em, r.id from mensagens r
      where r.workspace_id = ${ws} and r.conversa_id = ${conversaId} and r.id = ${antesDe})`);
  const linhas = await q
    .orderBy("m.criado_em", "desc")
    .orderBy("m.id", "desc")
    .limit(MENSAGENS_POR_PAGINA + 1)
    .execute();
  return {
    temAnteriores: linhas.length > MENSAGENS_POR_PAGINA,
    mensagens: linhas
      .slice(0, MENSAGENS_POR_PAGINA)
      .reverse()
      .map((m) => ({
        id: m.id,
        direcao: m.direcao,
        autor: m.autor,
        autorNome: m.autor_nome,
        tipo: m.tipo,
        texto: m.texto,
        status: m.status,
        erro: m.erro,
        criadoEm: new Date(m.criado_em),
      })),
  };
}

/** Muda com mensagem nova, estado de envio, atendimento, etiqueta ou etapa. Não lida fica de fora: abrir a zera. */
async function versaoDaConversa(trx: Trx, ws: string, id: string): Promise<string | null> {
  const { rows } = await sql<{ versao: string }>`
    select md5(concat_ws('|', v.ultima_mensagem_em, v.humano_desde, v.sdr_pausado, v.saiu_em, c.nome, c.telefone,
      c.etiquetas::text, g.id, g.etapa_id, f.fase, f.proximo_em, f.motivo_parada,
      (select string_agg(x.id::text || x.status, ',' order by x.criado_em, x.id) from (
        select m.id, m.status, m.criado_em from mensagens m
        where m.workspace_id = v.workspace_id and m.conversa_id = v.id
        order by m.criado_em desc, m.id desc limit ${MENSAGENS_POR_PAGINA}) x)
    )) as versao
    from ${ORIGEM} left join follow_ups f on f.workspace_id = v.workspace_id and f.conversa_id = v.id
    where v.workspace_id = ${ws} and v.id = ${id}`.execute(trx);
  return rows[0]?.versao ?? null;
}

async function lerConversa(trx: Trx, ws: string, id: string): Promise<Resultado<ConversaAberta>> {
  const { rows } = await sql<LinhaDaCaixa>`
    select ${COLUNAS} from ${ORIGEM} where v.workspace_id = ${ws} and v.id = ${id}`.execute(trx);
  const linha = rows[0];
  // A versão sai antes das mensagens: o que chegar no meio aparece agora ou na próxima sincronização.
  const versao = await versaoDaConversa(trx, ws, id);
  if (!linha || !versao) return falha("nao_encontrado");
  const followUp = await trx
    .selectFrom("follow_ups")
    .select(["fase", "proximo_em", "motivo_parada"])
    .where("workspace_id", "=", ws)
    .where("conversa_id", "=", id)
    .executeTakeFirst();
  const pagina = await lerMensagens(trx, ws, id, null);
  if (linha.nao_lidas > 0) {
    await trx
      .updateTable("conversas")
      .set({ nao_lidas: 0 })
      .where("workspace_id", "=", ws)
      .where("id", "=", id)
      .execute();
  }
  return ok({
    ...paraItem(linha),
    naoLidas: 0,
    ...pagina,
    versao,
    followUp: followUp
      ? {
          fase: followUp.fase,
          proximoEm: followUp.proximo_em ? new Date(followUp.proximo_em) : null,
          motivo: followUp.motivo_parada,
        }
      : null,
  });
}

/** Abre a conversa e zera as não lidas. */
export function abrirConversa(ctx: Ctx, id: string): Promise<Resultado<ConversaAberta>> {
  return rodar(ctx, "trabalhar", "conversas.abrir", async (trx) => {
    const v = analisar(uuid, id);
    return v.ok ? lerConversa(trx, ctx.workspaceId, v.data) : falha("nao_encontrado");
  });
}

const pedidoAnteriores = z.object({ conversaId: uuid, antesDe: uuid });

export function mensagensAnteriores(
  ctx: Ctx,
  entrada: unknown,
): Promise<Resultado<{ mensagens: MensagemNaTela[]; temAnteriores: boolean }>> {
  return rodar(ctx, "trabalhar", "conversas.anteriores", async (trx) => {
    const v = analisar(pedidoAnteriores, entrada);
    if (!v.ok) return v.resultado;
    return ok(await lerMensagens(trx, ctx.workspaceId, v.data.conversaId, v.data.antesDe));
  });
}

const pedidoSincronizar = z.object({ conversaId: uuid, versao: z.string().max(64) });

/** null = nada mudou desde `versao`; senão, a conversa inteira de novo. */
export function sincronizarConversa(ctx: Ctx, entrada: unknown): Promise<Resultado<ConversaAberta | null>> {
  return rodar<ConversaAberta | null>(ctx, "trabalhar", "conversas.sincronizar", async (trx) => {
    const v = analisar(pedidoSincronizar, entrada);
    if (!v.ok) return v.resultado;
    const atual = await versaoDaConversa(trx, ctx.workspaceId, v.data.conversaId);
    if (!atual) return falha("nao_encontrado");
    return atual === v.data.versao ? ok(null) : lerConversa(trx, ctx.workspaceId, v.data.conversaId);
  });
}
