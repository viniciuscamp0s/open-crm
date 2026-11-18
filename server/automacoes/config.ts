import "server-only";
import { z } from "zod";
import { esquemaAutomacao } from "@/lib/automacoes/regras";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { uuid } from "@/server/crm/esquemas";
import type { Trx } from "@/server/db/contexto";
import type { Automacao, StatusExecucao } from "@/server/db/tipos";

// Cadastro das automações (tela Configurações > Automações). Só dono e admin. Toda automação nasce
// desligada; ligar é um passo separado, depois de revisar. Referência a etapa, pessoa ou webhook é
// conferida ao salvar (do mesmo espaço), para a automação não nascer quebrada.

export type ExecucaoNaTela = {
  id: string;
  automacao_id: string;
  status: StatusExecucao;
  detalhe: string | null;
  criado_em: Date;
};

export function listarAutomacoes(ctx: Ctx): Promise<Resultado<{ automacoes: Automacao[]; execucoes: ExecucaoNaTela[] }>> {
  return rodar(ctx, "configurar", "automacoes.listar", async (trx) => {
    const automacoes = await trx
      .selectFrom("automacoes")
      .selectAll()
      .where("workspace_id", "=", ctx.workspaceId)
      .orderBy("criado_em")
      .execute();
    const execucoes = await trx
      .selectFrom("automacao_execucoes")
      .select(["id", "automacao_id", "status", "detalhe", "criado_em"])
      .where("workspace_id", "=", ctx.workspaceId)
      .orderBy("criado_em", "desc")
      .limit(50)
      .execute();
    return ok({ automacoes, execucoes });
  });
}

async function referenciasValidas(trx: Trx, workspaceId: string, d: z.infer<typeof esquemaAutomacao>): Promise<string[]> {
  const ruins: string[] = [];
  for (const [i, a] of d.acoes.entries()) {
    if (a.tipo === "mover_etapa") {
      const e = await trx.selectFrom("etapas").select("id").where("workspace_id", "=", workspaceId).where("id", "=", a.etapaId).executeTakeFirst();
      if (!e) ruins.push(`acao-${i}`);
    }
    const pessoa = a.tipo === "atribuir" ? a.userId : a.tipo === "criar_tarefa" && !["do_negocio", "ninguem"].includes(a.responsavel) ? a.responsavel : null;
    if (pessoa) {
      const m = await trx.selectFrom("membros").select("user_id").where("workspace_id", "=", workspaceId).where("user_id", "=", pessoa).executeTakeFirst();
      if (!m) ruins.push(`acao-${i}`);
    }
    if (a.tipo === "chamar_webhook") {
      const w = await trx.selectFrom("webhooks_saida").select("id").where("workspace_id", "=", workspaceId).where("id", "=", a.webhookId).executeTakeFirst();
      if (!w) ruins.push(`acao-${i}`);
    }
  }
  return ruins;
}

const comId = z.object({ id: z.union([uuid, z.literal(""), z.null()]).optional() }).passthrough();

export function salvarAutomacao(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string }>> {
  return rodar(ctx, "configurar", "automacoes.salvar", async (trx) => {
    const idLido = comId.safeParse(entrada);
    if (!idLido.success) return falha("dados_invalidos", ["id"]);
    const v = analisar(esquemaAutomacao, entrada);
    if (!v.ok) return v.resultado;
    const d = v.data;
    const ruins = await referenciasValidas(trx, ctx.workspaceId, d);
    if (ruins.length) return falha("automacao_invalida", ruins);
    const valores = {
      nome: d.nome,
      gatilho: d.gatilho,
      dias_parado: d.diasParado,
      condicoes: JSON.stringify(d.condicoes),
      acoes: JSON.stringify(d.acoes),
    };
    const id = idLido.data.id;
    if (id) {
      const r = await trx
        .updateTable("automacoes")
        .set(valores)
        .where("workspace_id", "=", ctx.workspaceId)
        .where("id", "=", id)
        .executeTakeFirst();
      return Number(r.numUpdatedRows) === 1 ? ok({ id }) : falha("nao_encontrado");
    }
    const nova = await trx
      .insertInto("automacoes")
      .values({ ...valores, workspace_id: ctx.workspaceId, ativo: false, criado_por: ctx.userId })
      .returning("id")
      .executeTakeFirstOrThrow();
    return ok({ id: nova.id });
  });
}

const ligacao = z.object({ id: uuid, ativo: z.boolean() });

export function ligarAutomacao(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "automacoes.ligar", async (trx) => {
    const v = analisar(ligacao, entrada);
    if (!v.ok) return v.resultado;
    const r = await trx
      .updateTable("automacoes")
      .set({ ativo: v.data.ativo })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.id)
      .executeTakeFirst();
    return Number(r.numUpdatedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}

export function excluirAutomacao(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "automacoes.excluir", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return v.resultado;
    const r = await trx
      .deleteFrom("automacoes")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    return Number(r.numDeletedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}
