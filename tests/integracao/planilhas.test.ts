import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { lerCsv } from "@/lib/csv";
import type { Ctx } from "@/server/crm/base";
import { criarCampo } from "@/server/crm/campos";
import { listarContatos, salvarContato } from "@/server/crm/contatos";
import { exportarCsv } from "@/server/crm/exportar";
import { semearFunilPadrao } from "@/server/crm/funis";
import { importarPlanilha } from "@/server/crm/importar";
import { carregarQuadro } from "@/server/crm/quadro";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";
import { criarEspaco } from "../apoio/dados";

let banco: BancoDeTeste;
let ctx: Ctx;

beforeEach(async () => {
  banco = await novoBanco();
  const e = await criarEspaco(banco.db, "Loja");
  await banco.db.transaction().execute((trx) => semearFunilPadrao(trx, e.workspaceId));
  ctx = { workspaceId: e.workspaceId, userId: e.userId, papel: "admin" };
});
afterEach(async () => banco.fechar());

describe("importar planilha", () => {
  it("contatos: cria, completa o duplicado pelo telefone, cria a empresa pelo nome e relata cada linha", async () => {
    await criarCampo(ctx, { entidade: "contato", rotulo: "Cidade", tipo: "texto" });
    await salvarContato(ctx, { nome: "Ana Antiga", telefone: "11 98888-7777" });
    const csv = [
      "Nome;Telefone;E-mail;Empresa;Cidade",
      "Ana Nova;(11) 98888-7777;ana@ex.com;Padaria Sol;Santos",
      "Beto;21 97777-6666;;Padaria Sol;",
      ";11 96666-5555;;;",
      "Caio;999;;;",
    ].join("\n");
    const r = await importarPlanilha(ctx, {
      entidade: "contato",
      csv,
      mapeamento: { 0: "nome", 1: "telefone", 2: "email", 3: "empresa", 4: "campo:cidade" },
    });
    if (!r.ok) throw new Error(r.error.code);
    expect(r.data).toMatchObject({ criados: 1, atualizados: 1, erros: 2 });
    expect(r.data.linhas.map((l) => [l.linha, l.situacao])).toEqual([
      [2, "atualizado"],
      [3, "criado"],
      [4, "erro"],
      [5, "erro"],
    ]);

    const lista = await listarContatos(ctx, {});
    if (!lista.ok) throw new Error();
    expect(lista.data.itens.map((c) => [c.nome, c.empresa_nome])).toEqual([
      ["Ana Nova", "Padaria Sol"],
      ["Beto", "Padaria Sol"],
    ]);
    const empresas = await banco.db.selectFrom("empresas").select("nome").execute();
    expect(empresas).toHaveLength(1);
  });

  it("negócios: etapa pelo nome, contato ligado ou criado, valor em reais", async () => {
    const csv =
      "Título;Valor;Etapa;Contato;Telefone\nObra A;1.500,00;Negociação;Dora;11 95555-4444\nObra B;200;Etapa que não existe;;\n";
    const r = await importarPlanilha(ctx, {
      entidade: "negocio",
      csv,
      mapeamento: { 0: "titulo", 1: "valor", 2: "etapa", 3: "contato_nome", 4: "contato_telefone" },
    });
    if (!r.ok) throw new Error(r.error.code);
    expect(r.data).toMatchObject({ criados: 1, erros: 1 });
    expect(r.data.linhas[1]?.detalhe).toMatch(/etapa não encontrada/);
    const quadro = await carregarQuadro(ctx, null);
    if (!quadro.ok) throw new Error();
    const negociacao = quadro.data.colunas.find((c) => c.etapa.nome === "Negociação");
    expect(negociacao?.cartoes[0]).toMatchObject({
      titulo: "Obra A",
      valor_centavos: 150000,
      contato_nome: "Dora",
    });
  });

  it("membro não importa; planilha vazia e grande demais são recusadas", async () => {
    expect(
      await importarPlanilha(
        { ...ctx, papel: "membro" },
        { entidade: "contato", csv: "Nome\nA", mapeamento: { 0: "nome" } },
      ),
    ).toMatchObject({
      ok: false,
      error: { code: "sem_permissao" },
    });
    expect(
      await importarPlanilha(ctx, { entidade: "contato", csv: "Nome\n", mapeamento: { 0: "nome" } }),
    ).toMatchObject({
      ok: false,
      error: { code: "importacao_vazia" },
    });
    const grande = `Nome\n${"x\n".repeat(5001)}`;
    expect(
      await importarPlanilha(ctx, { entidade: "contato", csv: grande, mapeamento: { 0: "nome" } }),
    ).toMatchObject({
      ok: false,
      error: { code: "importacao_grande" },
    });
  });
});

describe("exportar CSV", () => {
  it("leva campos personalizados, protege fórmula e só sai para quem pode", async () => {
    await criarCampo(ctx, {
      entidade: "contato",
      rotulo: "Interesse",
      tipo: "selecao",
      opcoes: "Alto\nBaixo",
    });
    const c = await salvarContato(ctx, { nome: "=1+1", telefone: "11 98888-7777" });
    if (!c.ok) throw new Error();
    const def = await banco.db.selectFrom("campos_def").select("opcoes").executeTakeFirstOrThrow();
    await banco.db
      .updateTable("contatos")
      .set({ campos: JSON.stringify({ interesse: def.opcoes[0]?.id }) })
      .where("id", "=", c.data.id)
      .execute();
    const r = await exportarCsv(ctx, "contatos");
    if (!r.ok) throw new Error(r.error.code);
    const tabela = lerCsv(r.data.csv);
    expect(tabela.cabecalho).toContain("Interesse");
    const linha = tabela.linhas[0]!;
    expect(linha[1]).toBe("'=1+1");
    expect(linha[2]).toBe("+55 (11) 98888-7777".replace(/^\+/, "'+"));
    expect(linha.at(-1)).toBe("Alto");
    expect(await exportarCsv({ ...ctx, papel: "membro" }, "contatos")).toMatchObject({
      ok: false,
      error: { code: "sem_permissao" },
    });
  });
});
