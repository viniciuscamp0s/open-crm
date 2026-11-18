import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reiniciarAuthParaTestes } from "@/server/auth/auth";
import { aceitarConvite, aceitarConviteComContaNova, criarConvite, lerConvite } from "@/server/auth/convites";
import { loginPermitido } from "@/server/auth/limite-login";
import { chavePrimeiroAcesso, portaAberta, realizarPrimeiroAcesso } from "@/server/auth/primeiro-acesso";
import { espacosDoUsuario, mudarPapel, removerMembro } from "@/server/espacos";
import { donoDaInstalacao, marcaAtual, salvarMarca } from "@/server/instalacao";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";
import { adicionarMembro, criarEspaco, criarUsuario } from "../apoio/dados";

let banco: BancoDeTeste;
const SEGREDO = "segredo-de-teste-com-mais-de-trinta-e-dois-caracteres";

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", SEGREDO);
  banco = await novoBanco();
  reiniciarAuthParaTestes();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await banco.fechar();
});

const conta = { nome: "Dona", email: "dona@exemplo.test", senha: "12345678", nomeEspaco: "Minha empresa" };

describe("primeiro acesso", () => {
  it("cria dono, espaço e funil padrão; depois a porta fecha", async () => {
    expect(await portaAberta()).toBe(true);
    expect(await realizarPrimeiroAcesso({ ...conta, chave: "0000-0000-0000-0000" })).toMatchObject({
      ok: false,
      error: { code: "chave_primeiro_acesso_invalida" },
    });
    const r = await realizarPrimeiroAcesso({ ...conta, chave: chavePrimeiroAcesso(SEGREDO) });
    if (!r.ok) throw new Error(r.error.code);
    expect(await donoDaInstalacao()).toBe(r.data.userId);
    expect(await espacosDoUsuario(r.data.userId)).toEqual([
      { id: r.data.workspaceId, nome: "Minha empresa", papel: "dono" },
    ]);
    const etapas = await banco.db
      .selectFrom("etapas")
      .select("nome")
      .where("workspace_id", "=", r.data.workspaceId)
      .execute();
    expect(etapas).toHaveLength(5);
    const senha = await sql<{
      password: string;
    }>`select password from account where "userId" = ${r.data.userId}`.execute(banco.db);
    expect(senha.rows[0]?.password).toBeTruthy();
    expect(senha.rows[0]?.password).not.toContain("12345678");

    expect(await portaAberta()).toBe(false);
    expect(
      await realizarPrimeiroAcesso({ ...conta, email: "outra@x.test", chave: chavePrimeiroAcesso(SEGREDO) }),
    ).toMatchObject({
      ok: false,
      error: { code: "primeiro_acesso_fechado" },
    });
  });

  it("senha com menos de 8 caracteres é recusada", async () => {
    expect(
      await realizarPrimeiroAcesso({ ...conta, senha: "1234567", chave: chavePrimeiroAcesso(SEGREDO) }),
    ).toMatchObject({
      ok: false,
      error: { code: "dados_invalidos", campos: ["senha"] },
    });
  });

  it("só o dono da instalação muda a marca; logo SVG é recusada", async () => {
    const r = await realizarPrimeiroAcesso({ ...conta, chave: chavePrimeiroAcesso(SEGREDO) });
    if (!r.ok) throw new Error();
    const outro = await criarUsuario(banco.db);
    expect(await salvarMarca(outro, { nome: "X", cor: "#000000" })).toMatchObject({
      ok: false,
      error: { code: "sem_permissao" },
    });
    expect(
      await salvarMarca(r.data.userId, {
        nome: "Acme",
        cor: "#FF0000",
        logo: "data:image/svg+xml;base64,PHN2Zz4=",
      }),
    ).toMatchObject({
      ok: false,
      error: { code: "logo_invalida" },
    });
    expect((await salvarMarca(r.data.userId, { nome: "Acme", cor: "#FF0000" })).ok).toBe(true);
    expect(await marcaAtual()).toEqual({ nome: "Acme", cor: "#ff0000", logo: null });
  });
});

describe("convites", () => {
  it("link de uso único: conta nova entra com o papel do convite; o segundo uso é recusado", async () => {
    const e = await criarEspaco(banco.db, "Equipe");
    const ctx = { workspaceId: e.workspaceId, userId: e.userId, papel: "dono" as const };
    const c = await criarConvite(ctx, { papel: "admin" });
    if (!c.ok) throw new Error();
    expect(await lerConvite(c.data.token)).toMatchObject({ espacoNome: "Equipe", papel: "admin" });
    const guardado = await banco.db.selectFrom("convites").select("token_hash").executeTakeFirstOrThrow();
    expect(guardado.token_hash).not.toBe(c.data.token);

    const r = await aceitarConviteComContaNova(c.data.token, {
      nome: "Nova",
      email: "nova@x.test",
      senha: "abcdefgh",
    });
    if (!r.ok) throw new Error(r.error.code);
    expect(await espacosDoUsuario(r.data.userId)).toEqual([
      { id: e.workspaceId, nome: "Equipe", papel: "admin" },
    ]);

    const terceiro = await criarUsuario(banco.db);
    expect(await aceitarConvite(c.data.token, terceiro)).toMatchObject({
      ok: false,
      error: { code: "convite_invalido" },
    });
    expect(
      await aceitarConviteComContaNova(c.data.token, { nome: "X", email: "x@x.test", senha: "abcdefgh" }),
    ).toMatchObject({
      ok: false,
      error: { code: "convite_invalido" },
    });
    expect(
      await banco.db.selectFrom("user").select("id").where("email", "=", "x@x.test").executeTakeFirst(),
    ).toBeUndefined();
  });

  it("convite vencido não vale; membro não convida; quem já é membro não é rebaixado", async () => {
    const e = await criarEspaco(banco.db, "Equipe");
    const ctx = { workspaceId: e.workspaceId, userId: e.userId, papel: "dono" as const };
    const antigo = await criarConvite(ctx, { papel: "membro" }, new Date(Date.now() - 8 * 86_400_000));
    if (!antigo.ok) throw new Error();
    expect(await lerConvite(antigo.data.token)).toBeNull();
    const membro = await adicionarMembro(banco.db, e.workspaceId, "membro");
    expect(
      await criarConvite({ ...ctx, userId: membro, papel: "membro" }, { papel: "membro" }),
    ).toMatchObject({ ok: false, error: { code: "sem_permissao" } });
    const novo = await criarConvite(ctx, { papel: "membro" });
    if (!novo.ok) throw new Error();
    await aceitarConvite(novo.data.token, e.userId);
    expect((await espacosDoUsuario(e.userId))[0]?.papel).toBe("dono");
  });

  it("o espaço nunca fica sem dono; admin não mexe no dono", async () => {
    const e = await criarEspaco(banco.db, "Equipe");
    const dono = { workspaceId: e.workspaceId, userId: e.userId, papel: "dono" as const };
    const admin = await adicionarMembro(banco.db, e.workspaceId, "admin");
    expect(await mudarPapel(dono, { userId: e.userId, papel: "admin" })).toMatchObject({
      ok: false,
      error: { code: "dono_unico" },
    });
    expect(await removerMembro({ ...dono, userId: admin, papel: "admin" }, e.userId)).toMatchObject({
      ok: false,
      error: { code: "sem_permissao" },
    });
    expect((await mudarPapel(dono, { userId: admin, papel: "dono" })).ok).toBe(true);
    expect((await mudarPapel(dono, { userId: e.userId, papel: "membro" })).ok).toBe(true);
  });
});

describe("limite de login da tela", () => {
  it("barra a 11ª tentativa no mesmo e-mail e a 31ª do mesmo IP, e reabre depois da janela", async () => {
    const t0 = 1_800_000_000_000;
    for (let i = 0; i < 10; i++) expect(await loginPermitido("ana@exemplo.test", null, t0 + i)).toBe(true);
    expect(await loginPermitido("ana@exemplo.test", null, t0 + 11)).toBe(false);
    expect(await loginPermitido("outra@exemplo.test", null, t0 + 12)).toBe(true);
    expect(await loginPermitido("ana@exemplo.test", null, t0 + 15 * 60 * 1000 + 1)).toBe(true);
    for (let i = 0; i < 30; i++)
      expect(await loginPermitido(`p${i}@exemplo.test`, "203.0.113.50", t0 + i)).toBe(true);
    expect(await loginPermitido("p99@exemplo.test", "203.0.113.50", t0 + 31)).toBe(false);
  });
});
