import "server-only";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { Kysely, type LogEvent, PostgresDialect } from "kysely";
import pg from "pg";
import { log } from "@/server/log";
import {
  CONVERSORES_PGLITE,
  dataComoTexto,
  OID_DATE,
  OID_INT8,
  OID_NUMERIC,
  paraNumero,
} from "./conversores";
import { aplicarMigracoes, executorPglite, lerMigracoes } from "./migrar";
import { criarPoolPglite } from "./pglite-pool";
import type { Database } from "./tipos";

export type Db = Kysely<Database>;
type GlobalComDb = typeof globalThis & { __openCrmDb?: Db };

// Consulta acima deste tempo vira log com a duração e o SQL (sem os valores dos parâmetros).
const LIMIAR_CONSULTA_LENTA_MS = 300;

function registrarConsulta(evento: LogEvent): void {
  const sqlCurto = evento.query.sql.slice(0, 300);
  if (evento.level === "error") {
    log.erro("db.consulta", "consulta_falhou", evento.error, {
      duracaoMs: evento.queryDurationMillis,
      sql: sqlCurto,
    });
  } else if (evento.queryDurationMillis >= LIMIAR_CONSULTA_LENTA_MS) {
    log.aviso("db.consulta", "consulta_lenta", {
      duracaoMs: Math.round(evento.queryDurationMillis),
      sql: sqlCurto,
    });
  }
}

function criarDbPostgres(url: string): Db {
  pg.types.setTypeParser(OID_INT8, paraNumero);
  pg.types.setTypeParser(OID_NUMERIC, paraNumero);
  pg.types.setTypeParser(OID_DATE, dataComoTexto);
  const pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.DATABASE_POOL_MAX) || 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on("error", (erro) => log.erro("db.pool", "conexao_ociosa_caiu", erro));
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }), log: registrarConsulta });
}

// Sem DATABASE_URL (desenvolvimento): PGlite em disco, migrado na primeira conexão.
function criarDbPglite(pasta: string): Db {
  return new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: async () => {
        const { PGlite } = await import("@electric-sql/pglite");
        const { pg_trgm } = await import("@electric-sql/pglite/contrib/pg_trgm");
        await mkdir(path.dirname(pasta), { recursive: true });
        const pglite = new PGlite(pasta, { parsers: CONVERSORES_PGLITE, extensions: { pg_trgm } });
        await aplicarMigracoes(executorPglite(pglite), await lerMigracoes());
        return criarPoolPglite(pglite);
      },
    }),
    log: registrarConsulta,
  });
}

export function getDb(): Db {
  const global = globalThis as GlobalComDb;
  if (!global.__openCrmDb) {
    const url = process.env.DATABASE_URL;
    if (!url && process.env.NODE_ENV === "production" && process.env.OPEN_CRM_PGLITE !== "1") {
      throw new Error("DATABASE_URL vazia em produção (veja docs/erros.md, banco_sem_url)");
    }
    global.__openCrmDb = url
      ? criarDbPostgres(url)
      : criarDbPglite(process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite"));
  }
  return global.__openCrmDb;
}

/** Só para testes: troca o banco do processo por um PGlite em memória. */
export function definirDbParaTestes(db: Db): void {
  (globalThis as GlobalComDb).__openCrmDb = db;
}
