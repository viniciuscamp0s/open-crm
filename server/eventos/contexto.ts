import "server-only";
import type { Fatos } from "@/lib/automacoes/regras";
import { sistema } from "@/server/db/contexto";

// O retrato do evento: contato e negócio como estão agora, no formato público (o mesmo que sai no webhook
// e na API), e os fatos que as condições das automações conferem. Lido pelo caminho de sistema, sempre
// filtrando o espaço do evento.

export type EventoGuardado = {
  id: string;
  workspace_id: string;
  tipo: string;
  contato_id: string | null;
  negocio_id: string | null;
  dados: Record<string, unknown>;
  cadeia: string[];
  criado_em: Date;
};

export type ContatoPublico = {
  id: string;
  nome: string;
  telefone: string | null;
  email: string | null;
  origem: string | null;
  etiquetas: string[];
  empresa_id: string | null;
  campos: Record<string, unknown>;
  criado_em: string;
};

export type NegocioPublico = {
  id: string;
  titulo: string;
  valor_centavos: number;
  status: string;
  funil_id: string;
  etapa_id: string;
  etapa_nome: string;
  contato_id: string | null;
  empresa_id: string | null;
  responsavel_id: string | null;
  previsao_fechamento: string | null;
  motivo_perda: string | null;
  campos: Record<string, unknown>;
  criado_em: string;
};

export type RetratoDoEvento = { contato: ContatoPublico | null; negocio: NegocioPublico | null; fatos: Fatos };

const iso = (d: Date | string) => new Date(d).toISOString();

export async function lerEvento(workspaceId: string, eventoId: string): Promise<EventoGuardado | null> {
  const ev = await sistema()
    .selectFrom("eventos")
    .selectAll()
    .where("workspace_id", "=", workspaceId)
    .where("id", "=", eventoId)
    .executeTakeFirst();
  return ev ? { ...ev, criado_em: new Date(ev.criado_em) } : null;
}

export async function contatoPublico(workspaceId: string, id: string): Promise<ContatoPublico | null> {
  const c = await sistema()
    .selectFrom("contatos")
    .select(["id", "nome", "telefone", "email", "origem", "etiquetas", "empresa_id", "campos", "criado_em"])
    .where("workspace_id", "=", workspaceId)
    .where("id", "=", id)
    .executeTakeFirst();
  return c ? { ...c, etiquetas: c.etiquetas ?? [], campos: c.campos ?? {}, criado_em: iso(c.criado_em) } : null;
}

export async function negocioPublico(workspaceId: string, id: string): Promise<NegocioPublico | null> {
  const n = await sistema()
    .selectFrom("negocios as n")
    .innerJoin("etapas as e", (j) => j.onRef("e.id", "=", "n.etapa_id").onRef("e.workspace_id", "=", "n.workspace_id"))
    .select([
      "n.id",
      "n.titulo",
      "n.valor_centavos",
      "n.status",
      "n.funil_id",
      "n.etapa_id",
      "e.nome as etapa_nome",
      "n.contato_id",
      "n.empresa_id",
      "n.responsavel_id",
      "n.previsao_fechamento",
      "n.motivo_perda",
      "n.campos",
      "n.criado_em",
    ])
    .where("n.workspace_id", "=", workspaceId)
    .where("n.id", "=", id)
    .executeTakeFirst();
  return n
    ? {
        ...n,
        valor_centavos: Number(n.valor_centavos),
        previsao_fechamento: n.previsao_fechamento ? String(n.previsao_fechamento) : null,
        campos: n.campos ?? {},
        criado_em: iso(n.criado_em),
      }
    : null;
}

/** Evento só de contato (mensagem, etiqueta): o negócio aberto mais recente dele entra no retrato. */
async function negocioAbertoDoContato(workspaceId: string, contatoId: string): Promise<string | null> {
  const n = await sistema()
    .selectFrom("negocios")
    .select("id")
    .where("workspace_id", "=", workspaceId)
    .where("contato_id", "=", contatoId)
    .where("status", "=", "aberto")
    .orderBy("criado_em", "desc")
    .limit(1)
    .executeTakeFirst();
  return n?.id ?? null;
}

export async function retratar(ev: EventoGuardado): Promise<RetratoDoEvento> {
  const ws = ev.workspace_id;
  const negocio = ev.negocio_id
    ? await negocioPublico(ws, ev.negocio_id)
    : ev.contato_id
      ? await negocioAbertoDoContato(ws, ev.contato_id).then((id) => (id ? negocioPublico(ws, id) : null))
      : null;
  const contatoId = ev.contato_id ?? negocio?.contato_id ?? null;
  const contato = contatoId ? await contatoPublico(ws, contatoId) : null;
  const texto = typeof ev.dados.texto === "string" ? ev.dados.texto : null;
  const fatos: Fatos = {
    ...(negocio
      ? {
          funilId: negocio.funil_id,
          etapaId: negocio.etapa_id,
          valorCentavos: negocio.valor_centavos,
          responsavelId: negocio.responsavel_id,
        }
      : {}),
    ...(contato ? { origem: contato.origem, etiquetas: contato.etiquetas } : {}),
    ...(texto !== null ? { texto } : {}),
  };
  // Etapa mudou: a condição vale para a etapa do momento do evento, não para onde o negócio está agora
  // (outra automação pode já ter movido de novo).
  if (ev.tipo === "negocio.etapa_mudou" && typeof ev.dados.para === "string") fatos.etapaId = ev.dados.para;
  return { contato, negocio, fatos };
}
