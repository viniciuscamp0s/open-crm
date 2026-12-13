import { afterEach, describe, expect, it, vi } from "vitest";
import { conferirAmbiente } from "@/lib/ambiente";
import { chaveConfere, chavePrimeiroAcesso } from "@/server/auth/primeiro-acesso";
import { cifrar, decifrar } from "@/server/cifra";
import { ErroMigracao, planejarMigracoes } from "@/server/db/migrar";
import { conferirBearer } from "@/server/segredo";

const SEGREDO = "s".repeat(40);

afterEach(() => vi.unstubAllEnvs());

describe("segredo de rota interna (fail-closed, tempo constante)", () => {
  it("sem segredo no ambiente, nada passa", () => {
    expect(conferirBearer(`Bearer ${SEGREDO}`, undefined)).toBe("sem_segredo_no_ambiente");
    expect(conferirBearer(`Bearer ${SEGREDO}`, "curto")).toBe("sem_segredo_no_ambiente");
  });
  it("confere o bearer", () => {
    expect(conferirBearer(`Bearer ${SEGREDO}`, SEGREDO)).toBe("ok");
    expect(conferirBearer(`Bearer ${SEGREDO}x`, SEGREDO)).toBe("recusado");
    expect(conferirBearer(SEGREDO, SEGREDO)).toBe("recusado");
    expect(conferirBearer(null, SEGREDO)).toBe("recusado");
  });
});

describe("chave do primeiro acesso", () => {
  it("é estável para o mesmo segredo, muda com o segredo e aceita digitação sem traço", () => {
    const chave = chavePrimeiroAcesso(SEGREDO);
    expect(chave).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/);
    expect(chavePrimeiroAcesso(SEGREDO)).toBe(chave);
    expect(chavePrimeiroAcesso("t".repeat(40))).not.toBe(chave);
    expect(chaveConfere(chave.replace(/-/g, "").toLowerCase(), SEGREDO)).toBe(true);
    expect(chaveConfere("0000-0000-0000-0000", SEGREDO)).toBe(false);
    expect(chaveConfere("", SEGREDO)).toBe(false);
  });
});

describe("cifra de segredo de integração", () => {
  it("vai e volta, e recusa sem a chave no ambiente", () => {
    vi.stubEnv("OPEN_CRM_CHAVE_CIFRA", "c".repeat(40));
    const guardado = cifrar("token-da-integracao");
    expect(guardado).toMatch(/^v1\./);
    expect(guardado).not.toContain("token");
    expect(decifrar(guardado)).toBe("token-da-integracao");
    // Adultera um bit do dado cifrado: trocar o fim do texto por letras fixas às vezes dava o mesmo byte (1 em 256).
    const [versao, iv, tag, dado] = guardado.split(".");
    const bytes = Buffer.from(dado ?? "", "base64url");
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    expect(() => decifrar([versao, iv, tag, bytes.toString("base64url")].join("."))).toThrow();
    vi.stubEnv("OPEN_CRM_CHAVE_CIFRA", "");
    expect(() => cifrar("x")).toThrow(/OPEN_CRM_CHAVE_CIFRA/);
  });
});

describe("conferência do ambiente de produção", () => {
  const bom = {
    DATABASE_URL: "postgres://u:p@h:5432/b",
    BETTER_AUTH_SECRET: "a".repeat(40),
    OPEN_CRM_SEGREDO_INTERNO: "b".repeat(40),
    OPEN_CRM_CHAVE_CIFRA: "c".repeat(40),
    APP_URL: "https://crm.exemplo.com",
  };
  it("ambiente completo passa", () => expect(conferirAmbiente(bom)).toEqual([]));
  it("aponta causa e solução de cada problema", () => {
    const p = conferirAmbiente({
      ...bom,
      DATABASE_URL: "postgres://u:[YOUR-PASSWORD]@h/b",
      BETTER_AUTH_SECRET: "curto",
      APP_URL: "https://x.com/",
    });
    expect(p.map((x) => x.variavel)).toEqual(["DATABASE_URL", "BETTER_AUTH_SECRET", "APP_URL"]);
    expect(p.every((x) => x.solucao.length > 10)).toBe(true);
  });
  it("segredos repetidos são recusados", () => {
    const p = conferirAmbiente({ ...bom, OPEN_CRM_CHAVE_CIFRA: bom.BETTER_AUTH_SECRET });
    expect(p[0]?.causa).toBe("valores repetidos");
  });
});

describe("faixas de migração", () => {
  const m = (nome: string, origem: "oficial" | "custom" = "oficial") => ({ nome, origem, sql: "" });
  it("ordena oficiais e custom juntas", () => {
    expect(
      planejarMigracoes([m("9000_minha.sql", "custom"), m("0002_b.sql"), m("0001_a.sql")]).map((x) => x.nome),
    ).toEqual(["0001_a.sql", "0002_b.sql", "9000_minha.sql"]);
  });
  it.each([
    [[m("0005_x.sql", "custom")], /custom_fora_da_faixa.*0005_x/],
    [[m("9001_x.sql")], /oficial_na_faixa_custom/],
    [[m("0001_a.sql"), m("0001_b.sql")], /numero_repetido/],
    [[m("1_A.sql")], /nome_invalido/],
  ])("recusa com mensagem que diz o arquivo", (arquivos, mensagem) => {
    expect(() => planejarMigracoes(arquivos)).toThrow(ErroMigracao);
    expect(() => planejarMigracoes(arquivos)).toThrow(mensagem);
  });
});
