import { writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import type { TestProject } from "vitest/node";
import { CONVERSORES_PGLITE } from "../../server/db/conversores";
import { aplicarMigracoes, executorPglite, lerMigracoes } from "../../server/db/migrar";

declare module "vitest" {
  export interface ProvidedContext {
    modeloPglite: string;
  }
}

// Migra uma vez e guarda o banco pronto num arquivo; cada teste parte de uma cópia (tests/apoio/banco.ts).
export default async function setup(projeto: TestProject): Promise<void> {
  const arquivo = path.join(os.tmpdir(), `open-crm-modelo-${process.pid}-${Date.now()}.tar`);
  const modelo = new PGlite({ parsers: CONVERSORES_PGLITE, extensions: { pg_trgm } });
  try {
    await aplicarMigracoes(executorPglite(modelo), await lerMigracoes(process.cwd()));
    const dump = await modelo.dumpDataDir("none");
    await writeFile(arquivo, new Uint8Array(await dump.arrayBuffer()));
  } finally {
    await modelo.close();
  }
  projeto.provide("modeloPglite", arquivo);
}
