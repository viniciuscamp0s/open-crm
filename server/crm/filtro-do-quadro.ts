import "server-only";
import { type RawBuilder, sql } from "kysely";
import { z } from "zod";
import { FUSO_PADRAO } from "@/lib/agenda";
import { DIAS_PARADO_PADRAO } from "@/lib/painel";
import type { FiltrosDoQuadro } from "@/lib/quadro/filtros";
import { negocioCasa } from "./busca";

// O que cada filtro do Kanban quer dizer, num lugar só: cartões, totais, "carregar mais" e saúde do funil
// usam as mesmas condições, então os números sempre batem com o que está na tela.

export const filtrosDoQuadro = z.object({
  busca: z.string().max(100),
  responsavel: z.string().max(100).nullable(),
  etiquetas: z.array(z.string().max(40)).max(10),
  origem: z.string().max(100).nullable(),
  atendimento: z.enum(["ia", "equipe", "sem_conversa"]).nullable(),
  situacoes: z.array(z.enum(["parados", "nao_lidas", "esperando"])).max(3),
  periodo: z.union([z.literal(7), z.literal(30), z.literal(90)]).nullable(),
});

/** Junções que as condições usam. Apelidos: n negócio, et etapa, c contato, v conversa, s configuração do SDR. */
export const JUNCOES = sql`
  join etapas et on et.workspace_id = n.workspace_id and et.id = n.etapa_id
  left join contatos c on c.workspace_id = n.workspace_id and c.id = n.contato_id
  left join conversas v on v.workspace_id = n.workspace_id and v.contato_id = n.contato_id
  left join sdr_config s on s.workspace_id = n.workspace_id`;

/** A IA está cuidando: SDR ligado para este número (em teste, só os números de teste) e ninguém assumiu nem pausou. */
export const COM_A_IA = sql<boolean>`(
  coalesce(s.ligado, false) and v.humano_desde is null and not v.sdr_pausado
  and (s.modo = 'real' or coalesce(c.telefone = any (s.numeros_teste), false))
)`;

/** A última mensagem foi do contato. */
export const ULTIMA_DO_CONTATO = sql<boolean>`coalesce(v.ultima_entrada_em >= v.ultima_mensagem_em, false)`;

/** Espera a equipe: o contato falou por último, não pediu para sair e a IA não está cuidando. */
export const ESPERANDO = sql<boolean>`(v.id is not null and ${ULTIMA_DO_CONTATO} and v.saiu_em is null and not ${COM_A_IA})`;

export function fusoDaInstalacao(): string {
  return process.env.OPEN_CRM_FUSO || FUSO_PADRAO;
}

export function condicoes(
  workspaceId: string,
  funilId: string,
  f: FiltrosDoQuadro,
  agora: Date,
): RawBuilder<boolean> {
  const fuso = fusoDaInstalacao();
  const partes = [sql`n.workspace_id = ${workspaceId}`, sql`n.funil_id = ${funilId}`];
  if (f.busca) partes.push(negocioCasa("n.id", f.busca));
  if (f.responsavel === "sem") partes.push(sql`n.responsavel_id is null`);
  else if (f.responsavel) partes.push(sql`n.responsavel_id = ${f.responsavel}`);
  if (f.etiquetas.length) partes.push(sql`c.etiquetas && ${f.etiquetas}::text[]`);
  if (f.origem) partes.push(sql`c.origem = ${f.origem}`);
  if (f.atendimento === "sem_conversa") partes.push(sql`v.id is null`);
  if (f.atendimento === "ia") partes.push(sql`v.id is not null and ${COM_A_IA}`);
  if (f.atendimento === "equipe") partes.push(sql`v.id is not null and not ${COM_A_IA}`);
  if (f.situacoes.includes("nao_lidas")) partes.push(sql`v.nao_lidas > 0`);
  if (f.situacoes.includes("esperando")) partes.push(ESPERANDO);
  if (f.situacoes.includes("parados"))
    partes.push(sql`n.status = 'aberto' and (${agora}::timestamptz at time zone ${fuso})::date
      - (n.etapa_desde at time zone ${fuso})::date > coalesce(et.prazo_dias, ${DIAS_PARADO_PADRAO}::int)`);
  if (f.periodo) partes.push(sql`n.criado_em >= ${new Date(agora.getTime() - f.periodo * 86_400_000)}`);
  return sql<boolean>`(${sql.join(partes, sql` and `)})`;
}
