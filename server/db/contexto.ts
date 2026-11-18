import "server-only";
import { type Kysely, sql, type Transaction } from "kysely";
import { getDb } from "./index";
import type { Database, Papel } from "./tipos";

// Os dois caminhos de acesso ao banco (docs/banco.md):
//
// comEspaco(): todo dado de negócio. Abre uma transação, assume o papel open_crm_app (o RLS vale) e grava
//   o espaço e o usuário da transação. Mesmo assim, toda consulta filtra workspace_id no código.
// sistema(): login, lista de espaços do usuário, aceite de convite, fila e instalação. Sem RLS; só para o
//   que acontece antes de existir espaço escolhido ou que é da instalação inteira.

export type Trx = Transaction<Database>;

export type Contexto = {
  workspaceId: string;
  userId: string | null;
  papel: Papel | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function comEspaco<T>(
  ctx: Pick<Contexto, "workspaceId" | "userId">,
  fn: (trx: Trx) => Promise<T>,
): Promise<T> {
  if (!UUID.test(ctx.workspaceId)) throw new Error("comEspaco: workspaceId inválido");
  return getDb()
    .transaction()
    .execute(async (trx) => {
      // set_config(..., true) vale só até o fim da transação: a conexão volta limpa para o pool.
      await sql`select set_config('role', 'open_crm_app', true),
                       set_config('app.workspace_id', ${ctx.workspaceId}, true),
                       set_config('app.user_id', ${ctx.userId ?? ""}, true)`.execute(trx);
      return fn(trx);
    });
}

export function sistema(): Kysely<Database> {
  return getDb();
}
