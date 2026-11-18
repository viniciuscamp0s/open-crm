import type { PGlite } from "@electric-sql/pglite";
import type { PostgresPool, PostgresPoolClient, PostgresQueryResult } from "kysely";

// O PGlite tem uma conexão só. Este pool a entrega a um pedido de cada vez: quem pede enquanto outra
// transação está com ela espera a devolução. Sem a fila, duas transações do Kysely se misturariam na
// mesma conexão e uma veria o meio da outra (inclusive o papel e o espaço gravados por comEspaco).

type Comando = PostgresQueryResult<unknown>["command"];

function comandoDe(sql: string, afetadas: number | undefined): Comando {
  return afetadas !== undefined && !/^\s*select\b/i.test(sql) ? "UPDATE" : "SELECT";
}

export function criarPoolPglite(pglite: PGlite): PostgresPool {
  let fila: Promise<void> = Promise.resolve();
  return {
    options: {},
    async connect(): Promise<PostgresPoolClient> {
      let liberar!: () => void;
      const anterior = fila;
      fila = new Promise<void>((resolve) => {
        liberar = resolve;
      });
      await anterior;
      let liberado = false;
      const cliente = {
        async query<R>(sql: string, parametros: ReadonlyArray<unknown>): Promise<PostgresQueryResult<R>> {
          const resultado = await pglite.query<R>(sql, [...parametros]);
          return {
            command: comandoDe(sql, resultado.affectedRows),
            rowCount: resultado.affectedRows ?? resultado.rows.length,
            rows: resultado.rows,
          };
        },
        release(): void {
          if (liberado) return;
          liberado = true;
          liberar();
        },
      };
      return cliente as unknown as PostgresPoolClient;
    },
    async end(): Promise<void> {
      await pglite.close();
    },
  };
}
