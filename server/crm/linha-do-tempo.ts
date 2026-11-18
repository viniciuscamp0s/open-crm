import "server-only";
import type { Trx } from "@/server/db/contexto";
import type { EventoLinha } from "@/server/db/tipos";
import { emitirDaLinhaDoTempo } from "@/server/eventos/emitir";

// Linha do tempo: todo evento que importa para a história de um contato, empresa ou negócio.
// Tipos fixos; a tela traduz cada um (app/_componentes/LinhaDoTempo.tsx). O tipo que tem evento público
// (lib/automacoes/eventos.ts) também dispara automações e webhooks, na mesma transação.

export const TIPOS_DE_EVENTO = [
  "nota",
  "contato_criado",
  "empresa_criada",
  "negocio_criado",
  "etapa_mudou",
  "negocio_ganho",
  "negocio_perdido",
  "negocio_reaberto",
  "tarefa_criada",
  "tarefa_concluida",
  "importado",
  "conversa_iniciada",
  "pediu_sair",
  "passou_para_humano",
  "humano_assumiu",
  "devolvida_ao_sdr",
  "etiqueta_adicionada",
  "lead_recebido",
  "automacao",
] as const;
export type TipoEvento = (typeof TIPOS_DE_EVENTO)[number];

export type NovoEvento = {
  tipo: TipoEvento;
  contatoId?: string | null;
  empresaId?: string | null;
  negocioId?: string | null;
  texto?: string | null;
  dados?: Record<string, unknown>;
};

export async function registrarEvento(
  trx: Trx,
  workspaceId: string,
  autorId: string | null,
  e: NovoEvento,
): Promise<void> {
  await trx
    .insertInto("linha_do_tempo")
    .values({
      workspace_id: workspaceId,
      tipo: e.tipo,
      contato_id: e.contatoId ?? null,
      empresa_id: e.empresaId ?? null,
      negocio_id: e.negocioId ?? null,
      autor_id: autorId,
      texto: e.texto ?? null,
      dados: JSON.stringify(e.dados ?? {}),
    })
    .execute();
  await emitirDaLinhaDoTempo(trx, workspaceId, e.tipo, e);
}

export type EventoComAutor = EventoLinha & { autor_nome: string | null };

export async function listarEventos(
  trx: Trx,
  workspaceId: string,
  alvo: { contatoId?: string; empresaId?: string; negocioId?: string },
  limite = 100,
): Promise<EventoComAutor[]> {
  let consulta = trx
    .selectFrom("linha_do_tempo as l")
    .leftJoin("user as u", "u.id", "l.autor_id")
    .selectAll("l")
    .select("u.name as autor_nome")
    .where("l.workspace_id", "=", workspaceId);
  if (alvo.contatoId) consulta = consulta.where("l.contato_id", "=", alvo.contatoId);
  if (alvo.empresaId) consulta = consulta.where("l.empresa_id", "=", alvo.empresaId);
  if (alvo.negocioId) consulta = consulta.where("l.negocio_id", "=", alvo.negocioId);
  return consulta.orderBy("l.criado_em", "desc").limit(limite).execute();
}
