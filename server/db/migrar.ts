import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

// Executor de migrações. Sem "server-only" de propósito: o script `npm run db:migrar` também o usa.
//
// Regras (docs/banco.md):
// - Nome `NNNN_descricao.sql`. Oficiais em db/migrations (0001 a 8999); de quem instala em
//   custom/migrations (9000 a 9999). Número fora da faixa recusa tudo, com o nome do arquivo.
// - Cada arquivo roda numa transação junto com o próprio registro em schema_migrations (nome + hash).
// - Migração aplicada não se edita: hash diferente recusa tudo. Correção vai num arquivo novo.

export type ArquivoMigracao = { nome: string; origem: "oficial" | "custom"; sql: string };

export type Executor = {
  exec(sql: string): Promise<void>;
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
};

export type RelatorioMigracao = { aplicadas: string[]; pendentes: string[] };

export class ErroMigracao extends Error {
  override name = "ErroMigracao";
}

const NOME_VALIDO = /^(\d{4})_[a-z0-9_]+\.sql$/;

const CRIAR_REGISTRO = `create table if not exists schema_migrations (
  nome text primary key,
  sha256 text not null,
  aplicada_em timestamptz not null default now()
)`;

export function hashMigracao(sql: string): string {
  return createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
}

/** Confere nome e faixa de cada arquivo e devolve a lista na ordem de aplicação. */
export function planejarMigracoes(arquivos: ArquivoMigracao[]): ArquivoMigracao[] {
  const vistos = new Map<string, string>();
  for (const arquivo of arquivos) {
    const casamento = NOME_VALIDO.exec(arquivo.nome);
    if (!casamento) {
      throw new ErroMigracao(
        `migracao_nome_invalido: ${arquivo.nome}. Use NNNN_descricao.sql (4 dígitos, minúsculas e _).`,
      );
    }
    const numero = Number(casamento[1]);
    if (arquivo.origem === "custom" && (numero < 9000 || numero > 9999)) {
      throw new ErroMigracao(
        `migracao_custom_fora_da_faixa: custom/migrations/${arquivo.nome}. Migrações de custom/ usam 9000 a 9999; renomeie o arquivo.`,
      );
    }
    if (arquivo.origem === "oficial" && numero >= 9000) {
      throw new ErroMigracao(
        `migracao_oficial_na_faixa_custom: db/migrations/${arquivo.nome}. A faixa 9000 a 9999 é de custom/.`,
      );
    }
    const prefixo = casamento[1] ?? "";
    const outro = vistos.get(prefixo);
    if (outro) {
      throw new ErroMigracao(`migracao_numero_repetido: ${outro} e ${arquivo.nome} usam ${prefixo}.`);
    }
    vistos.set(prefixo, arquivo.nome);
  }
  return [...arquivos].sort((a, b) => a.nome.localeCompare(b.nome));
}

async function lerPasta(pasta: string, origem: ArquivoMigracao["origem"]): Promise<ArquivoMigracao[]> {
  let nomes: string[];
  try {
    nomes = await readdir(pasta);
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw erro;
  }
  const sqls = nomes.filter((nome) => nome.endsWith(".sql"));
  return Promise.all(
    sqls.map(async (nome) => ({ nome, origem, sql: await readFile(path.join(pasta, nome), "utf8") })),
  );
}

export async function lerMigracoes(raiz: string = process.cwd()): Promise<ArquivoMigracao[]> {
  const oficiais = await lerPasta(path.join(raiz, "db", "migrations"), "oficial");
  const customizadas = await lerPasta(path.join(raiz, "custom", "migrations"), "custom");
  return planejarMigracoes([...oficiais, ...customizadas]);
}

export async function conferirMigracoes(
  executor: Executor,
  arquivos: ArquivoMigracao[],
): Promise<RelatorioMigracao> {
  await executor.exec(CRIAR_REGISTRO);
  const linhas = await executor.query<{ nome: string; sha256: string }>(
    "select nome, sha256 from schema_migrations order by nome",
  );
  const noBanco = new Map(linhas.map((linha) => [linha.nome, linha.sha256]));
  const nosArquivos = new Set(arquivos.map((arquivo) => arquivo.nome));
  const divergentes = arquivos
    .filter((arquivo) => noBanco.has(arquivo.nome) && noBanco.get(arquivo.nome) !== hashMigracao(arquivo.sql))
    .map((arquivo) => arquivo.nome);
  const sumidas = linhas.map((linha) => linha.nome).filter((nome) => !nosArquivos.has(nome));
  if (divergentes.length > 0) {
    throw new ErroMigracao(
      `migracao_editada_depois_de_aplicada: ${divergentes.join(", ")}. Desfaça a edição e escreva uma migração nova.`,
    );
  }
  if (sumidas.length > 0) {
    throw new ErroMigracao(
      `migracao_sumiu: ${sumidas.join(", ")} está no banco e não está nos arquivos. Restaure o arquivo.`,
    );
  }
  return {
    aplicadas: arquivos.filter((arquivo) => noBanco.has(arquivo.nome)).map((arquivo) => arquivo.nome),
    pendentes: arquivos.filter((arquivo) => !noBanco.has(arquivo.nome)).map((arquivo) => arquivo.nome),
  };
}

export async function aplicarMigracoes(
  executor: Executor,
  arquivos: ArquivoMigracao[],
): Promise<RelatorioMigracao> {
  const relatorio = await conferirMigracoes(executor, arquivos);
  for (const nome of relatorio.pendentes) {
    const arquivo = arquivos.find((candidato) => candidato.nome === nome);
    if (!arquivo) continue;
    await executor.exec("begin");
    try {
      await executor.exec(arquivo.sql);
      await executor.query("insert into schema_migrations (nome, sha256) values ($1, $2)", [
        nome,
        hashMigracao(arquivo.sql),
      ]);
      await executor.exec("commit");
    } catch (erro) {
      await executor.exec("rollback");
      const motivo = erro instanceof Error ? erro.message : String(erro);
      throw new ErroMigracao(`migracao_falhou: ${nome}: ${motivo}`);
    }
  }
  return { aplicadas: [...relatorio.aplicadas, ...relatorio.pendentes], pendentes: [] };
}

type PgliteLike = {
  exec(sql: string): Promise<unknown>;
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
};

export function executorPglite(pglite: PgliteLike): Executor {
  return {
    async exec(sql) {
      await pglite.exec(sql);
    },
    async query<T>(sql: string, params?: unknown[]) {
      return (await pglite.query<T>(sql, params)).rows;
    },
  };
}

type PgClientLike = { query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }> };

export function executorPg(cliente: PgClientLike): Executor {
  return {
    async exec(sql) {
      await cliente.query(sql);
    },
    async query<T>(sql: string, params?: unknown[]) {
      return (await cliente.query(sql, params)).rows as T[];
    },
  };
}

/** Postgres de verdade: trava de sessão para que duas instâncias subindo juntas não migrem ao mesmo tempo. */
export async function migrarPostgres(urlBanco: string, raiz?: string): Promise<RelatorioMigracao> {
  const { default: pg } = await import("pg");
  const cliente = new pg.Client({ connectionString: urlBanco });
  await cliente.connect();
  try {
    await cliente.query("set lock_timeout = '15s'");
    await cliente.query("select pg_advisory_lock(hashtext('open-crm:migracoes'))");
    try {
      return await aplicarMigracoes(executorPg(cliente), await lerMigracoes(raiz));
    } finally {
      await cliente.query("select pg_advisory_unlock(hashtext('open-crm:migracoes'))");
    }
  } finally {
    await cliente.end();
  }
}
