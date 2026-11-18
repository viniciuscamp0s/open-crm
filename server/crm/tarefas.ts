import "server-only";
import { z } from "zod";
import { type Balde, baldeDaTarefa, deCampoDataHora, FUSO_PADRAO } from "@/lib/agenda";
import { falha, ok, type Resultado } from "@/lib/resultado";
import type { Tarefa } from "@/server/db/tipos";
import { analisar, type Ctx, rodar } from "./base";
import { textoObrigatorio, textoOpcional, uuid, uuidOpcional } from "./esquemas";
import { registrarEvento } from "./linha-do-tempo";

const fuso = () => process.env.OPEN_CRM_FUSO || FUSO_PADRAO;

const dadosTarefa = z.object({
  id: uuidOpcional,
  titulo: textoObrigatorio(200),
  descricao: textoOpcional(5000),
  venceEm: z
    .union([z.string(), z.null()])
    .optional()
    .transform((v, c) => {
      if (!v) return null;
      const data = deCampoDataHora(v, fuso());
      if (!data) {
        c.addIssue({ code: "custom", message: "data_invalida" });
        return z.NEVER;
      }
      return data;
    }),
  responsavelId: z
    .union([z.string().max(100), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  contatoId: uuidOpcional,
  empresaId: uuidOpcional,
  negocioId: uuidOpcional,
});

export function salvarTarefa(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string }>> {
  return rodar(ctx, "trabalhar", "tarefas.salvar", async (trx) => {
    const v = analisar(dadosTarefa, entrada);
    if (!v.ok) return v.resultado;
    const d = v.data;
    const valores = {
      titulo: d.titulo,
      descricao: d.descricao,
      vence_em: d.venceEm,
      responsavel_id: d.responsavelId,
      contato_id: d.contatoId,
      empresa_id: d.empresaId,
      negocio_id: d.negocioId,
    };
    if (d.id) {
      const r = await trx
        .updateTable("tarefas")
        .set(valores)
        .where("workspace_id", "=", ctx.workspaceId)
        .where("id", "=", d.id)
        .executeTakeFirst();
      return Number(r.numUpdatedRows) === 1 ? ok({ id: d.id }) : falha("nao_encontrado");
    }
    const nova = await trx
      .insertInto("tarefas")
      .values({ ...valores, workspace_id: ctx.workspaceId, criado_por: ctx.userId })
      .returning("id")
      .executeTakeFirstOrThrow();
    if (d.contatoId || d.empresaId || d.negocioId) {
      await registrarEvento(trx, ctx.workspaceId, ctx.userId, {
        tipo: "tarefa_criada",
        texto: d.titulo,
        contatoId: d.contatoId,
        empresaId: d.empresaId,
        negocioId: d.negocioId,
      });
    }
    return ok({ id: nova.id });
  });
}

const conclusao = z.object({ id: uuid, concluida: z.boolean() });

export function concluirTarefa(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "trabalhar", "tarefas.concluir", async (trx) => {
    const v = analisar(conclusao, entrada);
    if (!v.ok) return v.resultado;
    const tarefa = await trx
      .selectFrom("tarefas")
      .selectAll()
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.id)
      .executeTakeFirst();
    if (!tarefa) return falha("nao_encontrado");
    if (!!tarefa.concluida_em === v.data.concluida) return ok(null);
    await trx
      .updateTable("tarefas")
      .set({ concluida_em: v.data.concluida ? new Date() : null })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", tarefa.id)
      .execute();
    if (v.data.concluida && (tarefa.contato_id || tarefa.empresa_id || tarefa.negocio_id)) {
      await registrarEvento(trx, ctx.workspaceId, ctx.userId, {
        tipo: "tarefa_concluida",
        texto: tarefa.titulo,
        contatoId: tarefa.contato_id,
        empresaId: tarefa.empresa_id,
        negocioId: tarefa.negocio_id,
      });
    }
    return ok(null);
  });
}

export function excluirTarefa(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "trabalhar", "tarefas.excluir", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const r = await trx
      .deleteFrom("tarefas")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    return Number(r.numDeletedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}

export type TarefaNaAgenda = Tarefa & {
  responsavel_nome: string | null;
  contato_nome: string | null;
  negocio_titulo: string | null;
  balde: Balde;
};

const filtroAgenda = z.object({
  minhas: z.boolean().optional().default(false),
  contatoId: uuidOpcional,
  empresaId: uuidOpcional,
  negocioId: uuidOpcional,
  incluirConcluidas: z.boolean().optional().default(false),
});

/** Tarefas em baldes: atrasadas, hoje, próximas, sem prazo (e concluídas recentes, se pedidas). */
export function listarAgenda(
  ctx: Ctx,
  entrada: unknown,
  agora: Date = new Date(),
): Promise<Resultado<Record<Balde, TarefaNaAgenda[]>>> {
  return rodar(ctx, "trabalhar", "tarefas.agenda", async (trx) => {
    const v = analisar(filtroAgenda, entrada);
    if (!v.ok) return v.resultado;
    const f = v.data;
    let q = trx
      .selectFrom("tarefas as t")
      .leftJoin("user as u", "u.id", "t.responsavel_id")
      .leftJoin("contatos as c", (j) =>
        j.onRef("c.id", "=", "t.contato_id").onRef("c.workspace_id", "=", "t.workspace_id"),
      )
      .leftJoin("negocios as n", (j) =>
        j.onRef("n.id", "=", "t.negocio_id").onRef("n.workspace_id", "=", "t.workspace_id"),
      )
      .selectAll("t")
      .select(["u.name as responsavel_nome", "c.nome as contato_nome", "n.titulo as negocio_titulo"])
      .where("t.workspace_id", "=", ctx.workspaceId);
    if (f.minhas) q = q.where("t.responsavel_id", "=", ctx.userId);
    if (f.contatoId) q = q.where("t.contato_id", "=", f.contatoId);
    if (f.empresaId) q = q.where("t.empresa_id", "=", f.empresaId);
    if (f.negocioId) q = q.where("t.negocio_id", "=", f.negocioId);
    if (!f.incluirConcluidas) q = q.where("t.concluida_em", "is", null);
    const linhas = await q
      .orderBy("t.vence_em", (o) => o.asc().nullsLast())
      .orderBy("t.criado_em")
      .limit(500)
      .execute();
    const baldes: Record<Balde, TarefaNaAgenda[]> = {
      atrasadas: [],
      hoje: [],
      proximas: [],
      sem_prazo: [],
      concluidas: [],
    };
    for (const l of linhas) {
      const balde = baldeDaTarefa(l, agora, fuso());
      baldes[balde].push({ ...l, balde });
    }
    return ok(baldes);
  });
}
