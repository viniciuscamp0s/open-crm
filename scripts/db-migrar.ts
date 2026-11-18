// npm run db:migrar        aplica as migrações pendentes no DATABASE_URL
// npm run db:migrar -- --conferir   (ou npm run db:conferir) só mostra o que falta, sem aplicar
import pg from "pg";
import { conferirMigracoes, executorPg, lerMigracoes, migrarPostgres } from "../server/db/migrar";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error(
    "DATABASE_URL vazia. Exemplo: DATABASE_URL=postgres://usuario:senha@host:5432/banco npm run db:migrar",
  );
  process.exit(1);
}

if (process.argv.includes("--conferir")) {
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    const r = await conferirMigracoes(executorPg(cliente), await lerMigracoes());
    console.log(
      `aplicadas: ${r.aplicadas.length}; pendentes: ${r.pendentes.length ? r.pendentes.join(", ") : "nenhuma"}`,
    );
  } finally {
    await cliente.end();
  }
} else {
  const r = await migrarPostgres(url);
  console.log(`ok: ${r.aplicadas.length} migrações aplicadas no total`);
}
