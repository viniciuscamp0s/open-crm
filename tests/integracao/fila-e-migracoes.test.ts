import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aplicarMigracoes, executorPglite, lerMigracoes } from "@/server/db/migrar";
import { ErroDefinitivo, enfileirar, processarFila, registrarTipo, situacaoDaFila } from "@/server/fila/fila";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";

describe("fila no banco", () => {
  let banco: BancoDeTeste;
  beforeEach(async () => {
    banco = await novoBanco();
  });
  afterEach(async () => banco.fechar());

  it("executa, reagenda com espera crescente e desiste no limite ou em erro definitivo", async () => {
    const agora = new Date("2026-11-18T12:00:00Z");
    const vistos: string[] = [];
    let falhasRestantes = 1;
    registrarTipo("teste.ok", async (t) => {
      vistos.push(String(t.dados.nome));
    });
    registrarTipo("teste.instavel", async () => {
      if (falhasRestantes-- > 0) throw new Error("rede caiu");
    });
    registrarTipo("teste.definitivo", async () => {
      throw new ErroDefinitivo("contato apagado");
    });
    await enfileirar({ tipo: "teste.ok", dados: { nome: "a" }, executarEm: agora });
    await enfileirar({ tipo: "teste.instavel", executarEm: agora });
    await enfileirar({ tipo: "teste.definitivo", executarEm: agora });
    await enfileirar({
      tipo: "teste.ok",
      dados: { nome: "futuro" },
      executarEm: new Date(agora.getTime() + 3_600_000),
    });

    expect(await processarFila(agora)).toEqual({ feitas: 1, reagendadas: 1, desistidas: 1 });
    expect(vistos).toEqual(["a"]);
    expect(await situacaoDaFila(agora)).toEqual({ pendentes: 0, atrasoMaximoS: 0 });

    const depois = new Date(agora.getTime() + 2 * 60_000);
    expect(await processarFila(depois)).toEqual({ feitas: 1, reagendadas: 0, desistidas: 0 });
    const linhas = await banco.db
      .selectFrom("fila_tarefas")
      .select(["tipo", "status", "tentativas"])
      .orderBy("id")
      .execute();
    expect(linhas.map((l) => l.status)).toEqual(["ok", "ok", "desistido", "pendente"]);
    expect(linhas[1]?.tentativas).toBe(2);
  });

  it("chave única não enfileira duas vezes e tarefa reservada não é pega de novo", async () => {
    const agora = new Date();
    expect(await enfileirar({ tipo: "teste.x", chaveUnica: "toque-1" })).not.toBeNull();
    expect(await enfileirar({ tipo: "teste.x", chaveUnica: "toque-1" })).toBeNull();
    await banco.db
      .updateTable("fila_tarefas")
      .set({ reservado_ate: new Date(agora.getTime() + 60_000) })
      .execute();
    expect(await processarFila(agora)).toEqual({ feitas: 0, reagendadas: 0, desistidas: 0 });
  });
});

describe("migrações", () => {
  it("aplica busca sem pg_trgm e mantém a normalização disponível", async () => {
    const pglite = new PGlite();
    try {
      await aplicarMigracoes(executorPglite(pglite), await lerMigracoes(process.cwd()));
      const extensao = await pglite.query<{ instalada: boolean }>(
        "select exists (select 1 from pg_extension where extname = 'pg_trgm') as instalada",
      );
      const normalizada = await pglite.query<{ busca: string }>(
        "select open_crm_normalizar_busca('  JOÃO  da Sílva ') as busca",
      );
      expect(extensao.rows[0]?.instalada).toBe(false);
      expect(normalizada.rows[0]?.busca).toBe("joao da silva");
    } finally {
      await pglite.close();
    }
  });

  it("migração já aplicada e editada depois é recusada com o nome do arquivo", async () => {
    const pglite = new PGlite();
    try {
      const arquivos = await lerMigracoes(process.cwd());
      await aplicarMigracoes(executorPglite(pglite), arquivos);
      const editadas = arquivos.map((a) =>
        a.nome.startsWith("0003") ? { ...a, sql: `${a.sql}\n-- mexi` } : a,
      );
      await expect(aplicarMigracoes(executorPglite(pglite), editadas)).rejects.toThrow(
        /editada_depois_de_aplicada: 0003_crm\.sql/,
      );
      const r = await aplicarMigracoes(executorPglite(pglite), arquivos);
      expect(r.pendentes).toEqual([]);
    } finally {
      await pglite.close();
    }
  });
});
