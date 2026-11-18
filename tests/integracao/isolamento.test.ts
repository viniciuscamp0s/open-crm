import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { comEspaco } from "@/server/db/contexto";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";
import { criarEspaco } from "../apoio/dados";

// PORTÃO DO CI: os dados de um espaço nunca aparecem, nem se ligam, a outro.
// Cada teste prova uma das duas proteções sozinha: o RLS (consulta "esquecendo" o filtro) e a chave
// composta (ligação entre espaços recusada pelo banco mesmo no caminho de sistema).

let banco: BancoDeTeste;
let a: { workspaceId: string; userId: string };
let b: { workspaceId: string; userId: string };

async function semear(workspaceId: string, nome: string) {
  const db = banco.db;
  const empresa = await db
    .insertInto("empresas")
    .values({ workspace_id: workspaceId, nome: `${nome} Ltda`, nome_busca: `${nome} ltda` })
    .returning("id")
    .executeTakeFirstOrThrow();
  const contato = await db
    .insertInto("contatos")
    .values({ workspace_id: workspaceId, nome, nome_busca: nome.toLowerCase(), empresa_id: empresa.id })
    .returning("id")
    .executeTakeFirstOrThrow();
  const funil = await db
    .insertInto("funis")
    .values({ workspace_id: workspaceId, nome: "Vendas", padrao: true })
    .returning("id")
    .executeTakeFirstOrThrow();
  const etapa = await db
    .insertInto("etapas")
    .values({ workspace_id: workspaceId, funil_id: funil.id, nome: "Novo" })
    .returning("id")
    .executeTakeFirstOrThrow();
  const negocio = await db
    .insertInto("negocios")
    .values({ workspace_id: workspaceId, titulo: `Negócio ${nome}`, funil_id: funil.id, etapa_id: etapa.id })
    .returning("id")
    .executeTakeFirstOrThrow();
  return { empresa: empresa.id, contato: contato.id, funil: funil.id, etapa: etapa.id, negocio: negocio.id };
}

beforeEach(async () => {
  banco = await novoBanco();
  a = await criarEspaco(banco.db, "A");
  b = await criarEspaco(banco.db, "B");
});
afterEach(async () => banco.fechar());

const TABELAS = [
  "contatos",
  "empresas",
  "funis",
  "etapas",
  "negocios",
  "membros",
  "linha_do_tempo",
  "tarefas",
  "campos_def",
  "campos_etapa",
  "convites",
] as const;

describe("isolamento entre espaços", () => {
  it("RLS: consulta sem filtro dentro de comEspaco só vê o próprio espaço", async () => {
    await semear(a.workspaceId, "Ana");
    await semear(b.workspaceId, "Bia");
    for (const tabela of TABELAS) {
      const linhas = await comEspaco(a, (trx) => trx.selectFrom(tabela).select("workspace_id").execute());
      expect(
        linhas.every((linha) => linha.workspace_id === a.workspaceId),
        tabela,
      ).toBe(true);
    }
    const nomes = await comEspaco(a, (trx) => trx.selectFrom("contatos").select("nome").execute());
    expect(nomes.map((n) => n.nome)).toEqual(["Ana"]);
  });

  it("RLS: escrever no outro espaço é recusado, e update/delete não alcançam linhas dele", async () => {
    const dadosB = await semear(b.workspaceId, "Bia");
    await expect(
      comEspaco(a, (trx) =>
        trx
          .insertInto("contatos")
          .values({ workspace_id: b.workspaceId, nome: "Intrusa", nome_busca: "intrusa" })
          .execute(),
      ),
    ).rejects.toThrow(/row-level security/i);

    const alterados = await comEspaco(a, (trx) =>
      trx
        .updateTable("contatos")
        .set({ nome: "Trocado" })
        .where("id", "=", dadosB.contato)
        .executeTakeFirst(),
    );
    expect(Number(alterados.numUpdatedRows)).toBe(0);
    const apagados = await comEspaco(a, (trx) =>
      trx.deleteFrom("negocios").where("id", "=", dadosB.negocio).executeTakeFirst(),
    );
    expect(Number(apagados.numDeletedRows)).toBe(0);
    const intacto = await banco.db
      .selectFrom("contatos")
      .select("nome")
      .where("id", "=", dadosB.contato)
      .executeTakeFirstOrThrow();
    expect(intacto.nome).toBe("Bia");
  });

  it("RLS: mover a linha para outro espaço (update de workspace_id) é recusado", async () => {
    const dadosA = await semear(a.workspaceId, "Ana");
    await expect(
      comEspaco(a, (trx) =>
        trx
          .updateTable("contatos")
          .set({ workspace_id: b.workspaceId })
          .where("id", "=", dadosA.contato)
          .execute(),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("RLS: sem espaço gravado, nada aparece; tabelas de sistema são fechadas para o papel do app", async () => {
    await semear(a.workspaceId, "Ana");
    const db = banco.db;
    const semEspaco = await db.transaction().execute(async (trx) => {
      await sql`select set_config('role', 'open_crm_app', true)`.execute(trx);
      return trx.selectFrom("contatos").selectAll().execute();
    });
    expect(semEspaco).toHaveLength(0);
    for (const tabela of ["instalacao", "fila_tarefas", "session", "account"]) {
      await expect(
        comEspaco(a, (trx) => sql`select * from ${sql.table(tabela)}`.execute(trx)),
        tabela,
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it("RLS: o espaço vizinho não aparece na tabela de espaços", async () => {
    const vistos = await comEspaco(a, (trx) => trx.selectFrom("workspaces").select("id").execute());
    expect(vistos.map((v) => v.id)).toEqual([a.workspaceId]);
  });

  it("chave composta: o banco recusa ligar dado de um espaço a dado de outro, mesmo sem RLS", async () => {
    const dadosA = await semear(a.workspaceId, "Ana");
    const dadosB = await semear(b.workspaceId, "Bia");
    const db = banco.db;
    // contato de A apontando para empresa de B
    await expect(
      db
        .updateTable("contatos")
        .set({ empresa_id: dadosB.empresa })
        .where("id", "=", dadosA.contato)
        .execute(),
    ).rejects.toThrow(/foreign key/i);
    // negócio de A na etapa de B
    await expect(
      db
        .insertInto("negocios")
        .values({ workspace_id: a.workspaceId, titulo: "x", funil_id: dadosB.funil, etapa_id: dadosB.etapa })
        .execute(),
    ).rejects.toThrow(/foreign key/i);
    // responsável que não é membro do espaço
    await expect(
      db.updateTable("negocios").set({ responsavel_id: b.userId }).where("id", "=", dadosA.negocio).execute(),
    ).rejects.toThrow(/foreign key/i);
    // tarefa de A ligada a negócio de B
    await expect(
      db
        .insertInto("tarefas")
        .values({ workspace_id: a.workspaceId, titulo: "t", negocio_id: dadosB.negocio })
        .execute(),
    ).rejects.toThrow(/foreign key/i);
  });

  it("chave composta: a etapa precisa ser do mesmo funil do negócio", async () => {
    const dadosA = await semear(a.workspaceId, "Ana");
    const outroFunil = await banco.db
      .insertInto("funis")
      .values({ workspace_id: a.workspaceId, nome: "Pós-venda" })
      .returning("id")
      .executeTakeFirstOrThrow();
    await expect(
      banco.db
        .updateTable("negocios")
        .set({ funil_id: outroFunil.id })
        .where("id", "=", dadosA.negocio)
        .execute(),
    ).rejects.toThrow(/foreign key/i);
  });

  it("toda tabela com workspace_id tem RLS ligado (pega tabela nova esquecida)", async () => {
    const semRls = await sql<{ tabela: string }>`
      select c.relname as tabela
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
    `.execute(banco.db);
    expect(semRls.rows).toEqual([]);
  });
});
