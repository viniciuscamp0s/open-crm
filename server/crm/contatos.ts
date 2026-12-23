import "server-only";
import { sql } from "kysely";
import { z } from "zod";
import { etiquetasNovas, lerEtiquetas } from "@/lib/automacoes/etiquetas";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { numerosDaBusca } from "@/lib/telefone";
import { escaparLike, normalizarBusca, padraoDeNome } from "@/lib/texto";
import type { Trx } from "@/server/db/contexto";
import type { Contato } from "@/server/db/tipos";
import { analisar, type Ctx, rodar } from "./base";
import {
  busca,
  emailOpcional,
  POR_PAGINA,
  telefoneOpcional,
  textoObrigatorio,
  textoOpcional,
  uuid,
  uuidOpcional,
} from "./esquemas";
import { type EventoComAutor, listarEventos, registrarEvento } from "./linha-do-tempo";

const dadosContato = z.object({
  id: uuidOpcional,
  nome: textoObrigatorio(200),
  telefone: telefoneOpcional,
  email: emailOpcional,
  empresaId: uuidOpcional,
  origem: textoOpcional(100),
  notas: textoOpcional(5000),
  // Ausente = não mexe nas etiquetas; texto ("a, b") ou lista. Cada etiqueta nova vira contato.etiquetado.
  etiquetas: z
    .union([z.string().max(2000), z.array(z.string().max(100)).max(50), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : lerEtiquetas(v))),
});

async function registrarEtiquetasNovas(
  trx: Trx,
  ctx: Ctx,
  contatoId: string,
  antigas: string[],
  novas: string[] | undefined,
): Promise<void> {
  for (const etiqueta of etiquetasNovas(antigas, novas ?? antigas)) {
    await registrarEvento(trx, ctx.workspaceId, ctx.userId, {
      tipo: "etiqueta_adicionada",
      contatoId,
      texto: etiqueta,
      dados: { etiqueta },
    });
  }
}

export function salvarContato(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string }>> {
  return rodar(ctx, "trabalhar", "contatos.salvar", async (trx) => {
    const v = analisar(dadosContato, entrada);
    if (!v.ok) return v.resultado;
    const d = v.data;
    if (d.telefone) {
      const dono = await trx
        .selectFrom("contatos")
        .select("id")
        .where("workspace_id", "=", ctx.workspaceId)
        .where("telefone", "=", d.telefone)
        .executeTakeFirst();
      if (dono && dono.id !== d.id) return falha("telefone_em_uso");
    }
    const valores = {
      nome: d.nome,
      nome_busca: normalizarBusca(d.nome),
      telefone: d.telefone,
      email: d.email,
      empresa_id: d.empresaId,
      origem: d.origem,
      notas: d.notas,
      ...(d.etiquetas !== undefined ? { etiquetas: d.etiquetas } : {}),
    };
    if (d.id) {
      const antes = await trx
        .selectFrom("contatos")
        .select("etiquetas")
        .where("workspace_id", "=", ctx.workspaceId)
        .where("id", "=", d.id)
        .forUpdate()
        .executeTakeFirst();
      if (!antes) return falha("nao_encontrado");
      await trx
        .updateTable("contatos")
        .set(valores)
        .where("workspace_id", "=", ctx.workspaceId)
        .where("id", "=", d.id)
        .execute();
      await registrarEtiquetasNovas(trx, ctx, d.id, antes.etiquetas, d.etiquetas);
      return ok({ id: d.id });
    }
    const novo = await trx
      .insertInto("contatos")
      .values({ ...valores, workspace_id: ctx.workspaceId, criado_por: ctx.userId })
      .returning("id")
      .executeTakeFirstOrThrow();
    await registrarEvento(trx, ctx.workspaceId, ctx.userId, {
      tipo: "contato_criado",
      contatoId: novo.id,
      empresaId: d.empresaId,
    });
    await registrarEtiquetasNovas(trx, ctx, novo.id, [], d.etiquetas);
    return ok({ id: novo.id });
  });
}

export type ContatoNaLista = Pick<Contato, "id" | "nome" | "telefone" | "email" | "origem" | "criado_em"> & {
  empresa_nome: string | null;
};

/** Busca por nome (sem acento), telefone (dígitos) ou e-mail. Página de 25, com "tem mais". */
export function listarContatos(
  ctx: Ctx,
  entrada: unknown,
): Promise<Resultado<{ itens: ContatoNaLista[]; temMais: boolean; pagina: number }>> {
  return rodar(ctx, "trabalhar", "contatos.listar", async (trx) => {
    const v = analisar(busca, entrada);
    if (!v.ok) return v.resultado;
    const { termo, pagina } = v.data;
    let q = trx
      .selectFrom("contatos as c")
      .leftJoin("empresas as e", (j) =>
        j.onRef("e.id", "=", "c.empresa_id").onRef("e.workspace_id", "=", "c.workspace_id"),
      )
      .select([
        "c.id",
        "c.nome",
        "c.telefone",
        "c.email",
        "c.origem",
        "c.criado_em",
        "e.nome as empresa_nome",
      ])
      .where("c.workspace_id", "=", ctx.workspaceId);
    const t = termo.trim();
    if (t) {
      q = q.where((eb) =>
        eb.or([
          eb("c.nome_busca", "like", padraoDeNome(t)),
          eb("c.email", "like", `%${escaparLike(t.toLowerCase())}%`),
          ...numerosDaBusca(t).map((n) => eb("c.telefone", "like", `%${n}%`)),
        ]),
      );
    }
    const linhas = await q
      .orderBy("c.nome_busca")
      .orderBy("c.id")
      .limit(POR_PAGINA + 1)
      .offset((pagina - 1) * POR_PAGINA)
      .execute();
    return ok({ itens: linhas.slice(0, POR_PAGINA), temMais: linhas.length > POR_PAGINA, pagina });
  });
}

export type DetalheContato = {
  contato: Contato;
  empresa: { id: string; nome: string } | null;
  negocios: { id: string; titulo: string; valor_centavos: number; status: string; etapa_nome: string }[];
  eventos: EventoComAutor[];
};

export function obterContato(ctx: Ctx, id: unknown): Promise<Resultado<DetalheContato>> {
  return rodar(ctx, "trabalhar", "contatos.obter", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const contato = await trx
      .selectFrom("contatos")
      .selectAll()
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    if (!contato) return falha("nao_encontrado");
    const empresa = contato.empresa_id
      ? ((await trx
          .selectFrom("empresas")
          .select(["id", "nome"])
          .where("workspace_id", "=", ctx.workspaceId)
          .where("id", "=", contato.empresa_id)
          .executeTakeFirst()) ?? null)
      : null;
    const negocios = await negociosLigados(trx, ctx.workspaceId, { contatoId: contato.id });
    const eventos = await listarEventos(trx, ctx.workspaceId, { contatoId: contato.id });
    return ok({ contato, empresa, negocios, eventos });
  });
}

export async function negociosLigados(
  trx: Trx,
  workspaceId: string,
  alvo: { contatoId?: string; empresaId?: string },
) {
  let q = trx
    .selectFrom("negocios as n")
    .innerJoin("etapas as et", (j) =>
      j.onRef("et.id", "=", "n.etapa_id").onRef("et.workspace_id", "=", "n.workspace_id"),
    )
    .select(["n.id", "n.titulo", "n.valor_centavos", "n.status", "et.nome as etapa_nome"])
    .where("n.workspace_id", "=", workspaceId);
  if (alvo.contatoId) q = q.where("n.contato_id", "=", alvo.contatoId);
  if (alvo.empresaId) q = q.where("n.empresa_id", "=", alvo.empresaId);
  return q.orderBy("n.criado_em", "desc").limit(50).execute();
}

const nota = z.object({
  texto: textoObrigatorio(5000),
  contatoId: uuidOpcional,
  empresaId: uuidOpcional,
  negocioId: uuidOpcional,
});

/** Nota livre na linha do tempo de um contato, empresa ou negócio. */
export function adicionarNota(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "trabalhar", "linha.nota", async (trx) => {
    const v = analisar(nota, entrada);
    if (!v.ok) return v.resultado;
    const { texto, contatoId, empresaId, negocioId } = v.data;
    if (!contatoId && !empresaId && !negocioId) return falha("dados_invalidos", ["alvo"]);
    await registrarEvento(trx, ctx.workspaceId, ctx.userId, {
      tipo: "nota",
      texto,
      contatoId,
      empresaId,
      negocioId,
    });
    return ok(null);
  });
}

export function excluirContato(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "trabalhar", "contatos.excluir", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const r = await trx
      .deleteFrom("contatos")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    return Number(r.numDeletedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}

const pedidoEtiquetas = z.object({ contatoId: uuid, etiquetas: z.array(z.string().max(100)).max(50) });

/** Troca só as etiquetas do contato (cartão do Kanban); nenhum outro campo muda. */
export function definirEtiquetas(ctx: Ctx, entrada: unknown): Promise<Resultado<{ etiquetas: string[] }>> {
  return rodar(ctx, "trabalhar", "contatos.etiquetas", async (trx) => {
    const v = analisar(pedidoEtiquetas, entrada);
    if (!v.ok) return v.resultado;
    const { contatoId } = v.data;
    const etiquetas = lerEtiquetas(v.data.etiquetas);
    const antes = await trx
      .selectFrom("contatos")
      .select("etiquetas")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", contatoId)
      .forUpdate()
      .executeTakeFirst();
    if (!antes) return falha("nao_encontrado");
    await trx
      .updateTable("contatos")
      .set({ etiquetas })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", contatoId)
      .execute();
    await registrarEtiquetasNovas(trx, ctx, contatoId, antes.etiquetas, etiquetas);
    return ok({ etiquetas });
  });
}

/** Etiquetas e origens que existem no espaço, para os filtros. */
export async function valoresDosContatos(
  trx: Trx,
  ws: string,
): Promise<{ etiquetas: string[]; origens: string[] }> {
  const { rows } = await sql<{ tipo: string; valor: string }>`
    (select distinct 'etiqueta' as tipo, unnest(etiquetas) as valor from contatos where workspace_id = ${ws} order by valor limit 200)
    union all
    (select distinct 'origem', origem from contatos where workspace_id = ${ws} and origem is not null order by origem limit 200)`.execute(
    trx,
  );
  const de = (tipo: string) => rows.filter((r) => r.tipo === tipo).map((r) => r.valor);
  return { etiquetas: de("etiqueta"), origens: de("origem") };
}

export function listarEtiquetas(ctx: Ctx): Promise<Resultado<string[]>> {
  return rodar(ctx, "trabalhar", "contatos.valores", async (trx) =>
    ok((await valoresDosContatos(trx, ctx.workspaceId)).etiquetas),
  );
}

/** Opções curtas para o seletor de contato, por nome ou telefone. */
export function opcoesDeContato(ctx: Ctx, termo = ""): Promise<Resultado<{ id: string; nome: string }[]>> {
  return rodar(ctx, "trabalhar", "contatos.opcoes", async (trx) => {
    let q = trx.selectFrom("contatos").select(["id", "nome"]).where("workspace_id", "=", ctx.workspaceId);
    const t = String(termo).slice(0, 100).trim();
    if (t)
      q = q.where((eb) =>
        eb.or([
          eb("nome_busca", "like", padraoDeNome(t)),
          ...numerosDaBusca(t).map((n) => eb("telefone", "like", `%${n}%`)),
        ]),
      );
    return ok(await q.orderBy("nome_busca").orderBy("id").limit(20).execute());
  });
}
