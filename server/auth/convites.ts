import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { uuid } from "@/server/crm/esquemas";
import { sistema } from "@/server/db/contexto";
import { apagarConta, criarConta, dadosConta } from "./contas";

// Convite por link: 24 bytes aleatórios, guardado só o hash, validade de 7 dias, uso único.

export const VALIDADE_DO_CONVITE_DIAS = 7;

export function hashDoToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const novoConvite = z.object({ papel: z.enum(["admin", "membro"]) });

/** Devolve o token em claro uma única vez; depois só o hash existe. */
export function criarConvite(
  ctx: Ctx,
  entrada: unknown,
  agora: Date = new Date(),
): Promise<Resultado<{ token: string; expiraEm: Date }>> {
  return rodar(ctx, "gerir_equipe", "convites.criar", async (trx) => {
    const v = analisar(novoConvite, entrada);
    if (!v.ok) return v.resultado;
    if (v.data.papel === "admin" && ctx.papel === "membro") return falha("sem_permissao");
    const token = randomBytes(24).toString("base64url");
    const expiraEm = new Date(agora.getTime() + VALIDADE_DO_CONVITE_DIAS * 86_400_000);
    await trx
      .insertInto("convites")
      .values({
        workspace_id: ctx.workspaceId,
        token_hash: hashDoToken(token),
        papel: v.data.papel,
        criado_por: ctx.userId,
        expira_em: expiraEm,
      })
      .execute();
    return ok({ token, expiraEm });
  });
}

export function listarConvitesPendentes(ctx: Ctx) {
  return rodar(ctx, "gerir_equipe", "convites.listar", async (trx) =>
    ok(
      await trx
        .selectFrom("convites")
        .select(["id", "papel", "criado_em", "expira_em"])
        .where("workspace_id", "=", ctx.workspaceId)
        .where("aceito_em", "is", null)
        .where("cancelado_em", "is", null)
        .where("expira_em", ">", new Date())
        .orderBy("criado_em", "desc")
        .execute(),
    ),
  );
}

export function cancelarConvite(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "gerir_equipe", "convites.cancelar", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    await trx
      .updateTable("convites")
      .set({ cancelado_em: new Date() })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .where("aceito_em", "is", null)
      .execute();
    return ok(null);
  });
}

export type ConviteAberto = { workspaceId: string; espacoNome: string; papel: "admin" | "membro" };

/** Caminho de sistema: quem abre o link ainda não está no espaço. */
export async function lerConvite(token: string, agora: Date = new Date()): Promise<ConviteAberto | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const linha = await sistema()
    .selectFrom("convites as c")
    .innerJoin("workspaces as w", "w.id", "c.workspace_id")
    .select(["c.workspace_id", "w.nome", "c.papel"])
    .where("c.token_hash", "=", hashDoToken(token))
    .where("c.aceito_em", "is", null)
    .where("c.cancelado_em", "is", null)
    .where("c.expira_em", ">", agora)
    .executeTakeFirst();
  return linha ? { workspaceId: linha.workspace_id, espacoNome: linha.nome, papel: linha.papel } : null;
}

/** Consome o convite e cria o vínculo numa transação. Duas pessoas com o mesmo link: só a primeira entra. */
export async function aceitarConvite(
  token: string,
  userId: string,
  agora: Date = new Date(),
): Promise<Resultado<{ workspaceId: string }>> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return falha("convite_invalido");
  return sistema()
    .transaction()
    .execute(async (trx) => {
      const consumido = await trx
        .updateTable("convites")
        .set({ aceito_em: agora, aceito_por: userId })
        .where("token_hash", "=", hashDoToken(token))
        .where("aceito_em", "is", null)
        .where("cancelado_em", "is", null)
        .where("expira_em", ">", agora)
        .returning(["workspace_id", "papel"])
        .executeTakeFirst();
      if (!consumido) return falha("convite_invalido");
      // Quem já é membro mantém o papel que tem (o convite não rebaixa ninguém).
      await trx
        .insertInto("membros")
        .values({ workspace_id: consumido.workspace_id, user_id: userId, papel: consumido.papel })
        .onConflict((oc) => oc.columns(["workspace_id", "user_id"]).doNothing())
        .execute();
      return ok({ workspaceId: consumido.workspace_id });
    });
}

/** Pessoa sem conta: cria a conta e aceita. Se o convite foi usado no meio do caminho, a conta é desfeita. */
export async function aceitarConviteComContaNova(
  token: string,
  entrada: unknown,
): Promise<Resultado<{ userId: string; workspaceId: string }>> {
  if (!(await lerConvite(token))) return falha("convite_invalido");
  const v = dadosConta.safeParse(entrada);
  if (!v.success)
    return falha(
      "dados_invalidos",
      v.error.issues.map((i) => String(i.path[0])),
    );
  const conta = await criarConta(v.data);
  if (!conta.ok) return conta;
  const aceite = await aceitarConvite(token, conta.data.userId);
  if (!aceite.ok) {
    await apagarConta(conta.data.userId);
    return aceite;
  }
  return ok({ userId: conta.data.userId, workspaceId: aceite.data.workspaceId });
}
