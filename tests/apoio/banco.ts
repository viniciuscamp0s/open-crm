import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { Kysely, PostgresDialect } from "kysely";
import { inject } from "vitest";
import { CONVERSORES_PGLITE } from "@/server/db/conversores";
import { type Db, definirDbParaTestes } from "@/server/db/index";
import { criarPoolPglite } from "@/server/db/pglite-pool";
import type { Database } from "@/server/db/tipos";

export type BancoDeTeste = { db: Db; pglite: PGlite; fechar: () => Promise<void> };

/** Banco novo, já migrado, ligado como o banco do processo. Feche no afterEach. */
export async function novoBanco(): Promise<BancoDeTeste> {
  const tar = await readFile(inject("modeloPglite"));
  const pglite = new PGlite({
    loadDataDir: new Blob([tar]),
    parsers: CONVERSORES_PGLITE,
    extensions: { pg_trgm },
  });
  await pglite.waitReady;
  const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool: criarPoolPglite(pglite) }) });
  definirDbParaTestes(db);
  return { db, pglite, fechar: () => db.destroy() };
}
