import { randomUUID } from "node:crypto";
import type { Db } from "@/server/db/index";
import type { Papel } from "@/server/db/tipos";

// Fábricas de dado para os testes. Escrevem pelo caminho de sistema (sem RLS), como uma semente.

export async function criarUsuario(db: Db, nome = "Pessoa"): Promise<string> {
  const id = randomUUID();
  await db
    .insertInto("user")
    .values({ id, name: nome, email: `${id.slice(0, 8)}@exemplo.test`, emailVerified: true })
    .execute();
  return id;
}

export async function criarEspaco(
  db: Db,
  nome = "Espaço",
  dono?: string,
): Promise<{ workspaceId: string; userId: string }> {
  const userId = dono ?? (await criarUsuario(db, `Dono de ${nome}`));
  const ws = await db
    .insertInto("workspaces")
    .values({ nome, criado_por: userId })
    .returning("id")
    .executeTakeFirstOrThrow();
  await db.insertInto("membros").values({ workspace_id: ws.id, user_id: userId, papel: "dono" }).execute();
  return { workspaceId: ws.id, userId };
}

export async function adicionarMembro(db: Db, workspaceId: string, papel: Papel = "membro"): Promise<string> {
  const userId = await criarUsuario(db, `Membro ${papel}`);
  await db.insertInto("membros").values({ workspace_id: workspaceId, user_id: userId, papel }).execute();
  return userId;
}
