import "server-only";
import { z } from "zod";
import { PAPEIS, type PapelNoEspaco, podeMudarPapel } from "@/lib/papeis";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { semearFunilPadrao } from "@/server/crm/funis";
import { sistema } from "@/server/db/contexto";
import { ehDonoDaInstalacao } from "@/server/instalacao";

// Espaços de trabalho e membros.

export type EspacoDoUsuario = { id: string; nome: string; papel: PapelNoEspaco };

/** Caminho de sistema: ainda não há espaço escolhido quando se pergunta isto. */
export async function espacosDoUsuario(userId: string): Promise<EspacoDoUsuario[]> {
  return sistema()
    .selectFrom("membros as m")
    .innerJoin("workspaces as w", "w.id", "m.workspace_id")
    .select(["w.id", "w.nome", "m.papel"])
    .where("m.user_id", "=", userId)
    .orderBy("w.criado_em")
    .execute();
}

/** Cria o espaço, o dono e o funil padrão numa transação só. */
export async function criarEspacoComDono(userId: string, nome: string): Promise<string> {
  return sistema()
    .transaction()
    .execute(async (trx) => {
      const ws = await trx
        .insertInto("workspaces")
        .values({ nome, criado_por: userId })
        .returning("id")
        .executeTakeFirstOrThrow();
      await trx
        .insertInto("membros")
        .values({ workspace_id: ws.id, user_id: userId, papel: "dono" })
        .execute();
      await semearFunilPadrao(trx, ws.id);
      return ws.id;
    });
}

const nomeEspaco = z.string().trim().min(1).max(120);

/** Só o dono da instalação cria espaços novos (ninguém se cadastra sozinho no OPEN-CRM). */
export async function criarEspaco(userId: string, entrada: unknown): Promise<Resultado<{ id: string }>> {
  if (!(await ehDonoDaInstalacao(userId))) return falha("sem_permissao");
  const v = nomeEspaco.safeParse(entrada);
  if (!v.success) return falha("dados_invalidos", ["nome"]);
  return ok({ id: await criarEspacoComDono(userId, v.data) });
}

export function renomearEspaco(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "renomear_espaco", "espacos.renomear", async (trx) => {
    const v = analisar(nomeEspaco, entrada);
    if (!v.ok) return v.resultado;
    await trx.updateTable("workspaces").set({ nome: v.data }).where("id", "=", ctx.workspaceId).execute();
    return ok(null);
  });
}

export type Membro = { user_id: string; nome: string; email: string; papel: PapelNoEspaco; criado_em: Date };

export function listarMembros(ctx: Ctx): Promise<Resultado<Membro[]>> {
  return rodar(ctx, "trabalhar", "membros.listar", async (trx) =>
    ok(
      await trx
        .selectFrom("membros as m")
        .innerJoin("user as u", "u.id", "m.user_id")
        .select(["m.user_id", "u.name as nome", "u.email", "m.papel", "m.criado_em"])
        .where("m.workspace_id", "=", ctx.workspaceId)
        .orderBy("m.criado_em")
        .execute(),
    ),
  );
}

const mudanca = z.object({ userId: z.string().min(1).max(100), papel: z.enum(PAPEIS) });

export function mudarPapel(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "gerir_equipe", "membros.papel", async (trx) => {
    const v = analisar(mudanca, entrada);
    if (!v.ok) return v.resultado;
    const alvo = await trx
      .selectFrom("membros")
      .select("papel")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("user_id", "=", v.data.userId)
      .executeTakeFirst();
    if (!alvo) return falha("nao_encontrado");
    if (!podeMudarPapel(ctx.papel, alvo.papel, v.data.papel)) return falha("sem_permissao");
    if (alvo.papel === "dono" && v.data.papel !== "dono" && (await quantosDonos(trx, ctx.workspaceId)) <= 1) {
      return falha("dono_unico");
    }
    await trx
      .updateTable("membros")
      .set({ papel: v.data.papel })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("user_id", "=", v.data.userId)
      .execute();
    return ok(null);
  });
}

export function removerMembro(ctx: Ctx, userId: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "gerir_equipe", "membros.remover", async (trx) => {
    if (typeof userId !== "string" || !userId) return falha("dados_invalidos");
    const alvo = await trx
      .selectFrom("membros")
      .select("papel")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("user_id", "=", userId)
      .executeTakeFirst();
    if (!alvo) return falha("nao_encontrado");
    if (alvo.papel === "dono" && ctx.papel !== "dono") return falha("sem_permissao");
    if (alvo.papel === "dono" && (await quantosDonos(trx, ctx.workspaceId)) <= 1) return falha("dono_unico");
    await trx
      .deleteFrom("membros")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("user_id", "=", userId)
      .execute();
    return ok(null);
  });
}

async function quantosDonos(
  trx: Parameters<Parameters<typeof rodar>[3]>[0],
  workspaceId: string,
): Promise<number> {
  const r = await trx
    .selectFrom("membros")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .where("workspace_id", "=", workspaceId)
    .where("papel", "=", "dono")
    .executeTakeFirstOrThrow();
  return Number(r.n);
}
