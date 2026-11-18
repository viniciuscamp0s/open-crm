import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VARIAVEIS, VARIAVEIS_DO_AMBIENTE, VARIAVEIS_DO_DOCKER } from "@/lib/ambiente";
import { CODIGOS_DE_ERRO } from "@/lib/erros";

// Testes que policiam a documentação e o ambiente: o que a IA lê tem de bater com o que o código faz.

const RAIZ = process.cwd();
const ler = (arquivo: string) => readFileSync(path.join(RAIZ, arquivo), "utf8");

function arquivos(pasta: string, extensoes: string[]): string[] {
  const saida: string[] = [];
  const andar = (p: string) => {
    for (const nome of readdirSync(path.join(RAIZ, p))) {
      if (["node_modules", ".next", ".git", ".data", ".vitest", "coverage"].includes(nome)) continue;
      const rel = path.join(p, nome);
      if (statSync(path.join(RAIZ, rel)).isDirectory()) andar(rel);
      else if (extensoes.some((e) => nome.endsWith(e))) saida.push(rel);
    }
  };
  andar(pasta);
  return saida;
}

const DOCUMENTOS = [
  "AGENTS.md",
  "CLAUDE.md",
  "README.md",
  "custom/LEIA-ME.md",
  ...arquivos("docs", [".md"]),
  ...arquivos(".claude", [".md"]),
];

describe("documentação aponta para o que existe", () => {
  it.each(DOCUMENTOS)("%s: todo caminho citado entre crases existe", (doc) => {
    const citados = [...ler(doc).matchAll(/`([^`\s]+)`/g)]
      .map((m) => (m[1] ?? "").replace(/[:,.)]+$/, "").replace(/#.*$/, ""))
      .filter(
        (c) =>
          c.includes("/") &&
          !c.startsWith("/") &&
          !/[*<>{}$=]|^[a-z]+:\/\/|^node_modules|^@|^\.data\/|^[A-Z][A-Z_]+\//.test(c),
      );
    const faltando = citados.filter((c) => !existsSync(path.join(RAIZ, c)));
    expect(faltando, `caminhos citados que não existem em ${doc}`).toEqual([]);
  });

  it("todo código de erro tem linha em docs/erros.md", () => {
    const doc = ler("docs/erros.md");
    expect(CODIGOS_DE_ERRO.filter((c) => !doc.includes(`\`${c}\``))).toEqual([]);
  });

  it("CLAUDE.md delega ao AGENTS.md (uma fonte só)", () => {
    expect(ler("CLAUDE.md").trim()).toBe("@AGENTS.md");
  });

  it("toda skill de .claude/skills tem espelho idêntico em .agents/skills", () => {
    for (const skill of arquivos(".claude/skills", [".md"])) {
      const espelho = skill.replace(/^\.claude/, ".agents");
      expect(existsSync(path.join(RAIZ, espelho)), espelho).toBe(true);
      expect(ler(espelho)).toBe(ler(skill));
    }
  });
});

describe("variáveis de ambiente", () => {
  const lidasNoCodigo = new Set(
    arquivos(".", [".ts", ".tsx"])
      .filter((a) => !a.startsWith("tests"))
      .flatMap((a) => [...ler(a).matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1] ?? "")),
  );
  const nomes = new Set(VARIAVEIS.map((v) => v.nome));
  const noExemplo = new Set([...ler(".env.example").matchAll(/^([A-Z0-9_]+)=/gm)].map((m) => m[1] ?? ""));

  it("toda variável lida no código está em lib/ambiente.ts", () => {
    expect([...lidasNoCodigo].filter((n) => !nomes.has(n) && !VARIAVEIS_DO_AMBIENTE.includes(n))).toEqual([]);
  });
  it(".env.example e lib/ambiente.ts têm as mesmas variáveis", () => {
    expect([...nomes].filter((n) => !noExemplo.has(n))).toEqual([]);
    expect([...noExemplo].filter((n) => !nomes.has(n) && !VARIAVEIS_DO_DOCKER.includes(n))).toEqual([]);
  });
  it("nenhuma variável documentada está morta", () => {
    expect([...nomes].filter((n) => !lidasNoCodigo.has(n))).toEqual([]);
  });
});
