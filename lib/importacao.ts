import { type DefinicaoCampo, validarValor } from "./campos";
import type { TabelaCsv } from "./csv";
import { paraCentavos } from "./dinheiro";
import { normalizarTelefone } from "./telefone";
import { normalizarEmail } from "./texto";

// Importação de planilha, parte pura: mapeia colunas para campos, valida cada linha e devolve o que gravar
// ou o motivo do erro, linha a linha. Quem grava é server/crm/importar.ts.

export const LINHAS_MAXIMAS = 5000;
export const ENTIDADES_IMPORTAVEIS = ["contato", "empresa", "negocio"] as const;
export type EntidadeImportavel = (typeof ENTIDADES_IMPORTAVEIS)[number];

export const DESTINOS_FIXOS: Record<EntidadeImportavel, { chave: string; rotulo: string }[]> = {
  contato: [
    { chave: "nome", rotulo: "Nome" },
    { chave: "telefone", rotulo: "Telefone" },
    { chave: "email", rotulo: "E-mail" },
    { chave: "empresa", rotulo: "Empresa (nome)" },
    { chave: "origem", rotulo: "Origem" },
    { chave: "notas", rotulo: "Notas" },
  ],
  empresa: [
    { chave: "nome", rotulo: "Nome" },
    { chave: "site", rotulo: "Site" },
    { chave: "telefone", rotulo: "Telefone" },
    { chave: "email", rotulo: "E-mail" },
    { chave: "notas", rotulo: "Notas" },
  ],
  negocio: [
    { chave: "titulo", rotulo: "Título" },
    { chave: "valor", rotulo: "Valor (R$)" },
    { chave: "etapa", rotulo: "Etapa (nome)" },
    { chave: "previsao", rotulo: "Previsão de fechamento" },
    { chave: "contato_nome", rotulo: "Contato: nome" },
    { chave: "contato_telefone", rotulo: "Contato: telefone" },
    { chave: "contato_email", rotulo: "Contato: e-mail" },
    { chave: "empresa", rotulo: "Empresa (nome)" },
  ],
};

const OBRIGATORIO: Record<EntidadeImportavel, string> = {
  contato: "nome",
  empresa: "nome",
  negocio: "titulo",
};

/** Índice da coluna → destino ("nome", "telefone"... ou "campo:<chave>"). Coluna sem destino é ignorada. */
export type Mapeamento = Record<number, string>;

export type LinhaPlanejada =
  | {
      linha: number;
      ok: true;
      fixos: Record<string, string | number | null>;
      campos: Record<string, unknown>;
    }
  | { linha: number; ok: false; erro: string };

/** Sugere o destino de cada coluna pelo nome do cabeçalho. */
export function sugerirMapeamento(
  cabecalho: string[],
  entidade: EntidadeImportavel,
  defs: DefinicaoCampo[],
): Mapeamento {
  const simplificar = (s: string) =>
    s
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  const candidatos = [
    ...DESTINOS_FIXOS[entidade].map((d) => ({ destino: d.chave, nomes: [d.chave, d.rotulo] })),
    ...defs.map((d) => ({ destino: `campo:${d.chave}`, nomes: [d.chave, d.rotulo] })),
  ];
  const sinonimos: Record<string, string> = {
    celular: "telefone",
    whatsapp: "telefone",
    fone: "telefone",
    mail: "email",
  };
  const mapa: Mapeamento = {};
  const usados = new Set<string>();
  cabecalho.forEach((coluna, i) => {
    const s = simplificar(coluna);
    const alvo = sinonimos[s] ?? s;
    const achado = candidatos.find(
      (c) => !usados.has(c.destino) && c.nomes.some((n) => simplificar(n) === alvo),
    );
    if (achado) {
      mapa[i] = achado.destino;
      usados.add(achado.destino);
    }
  });
  return mapa;
}

/** "31/12/2026" ou "2026-12-31" → "2026-12-31". */
export function lerData(texto: string): string | null {
  const t = texto.trim();
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  const iso = br ? `${br[3]}-${br[2]?.padStart(2, "0")}-${br[1]?.padStart(2, "0")}` : t;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

function normalizarFixo(
  destino: string,
  valor: string,
): { ok: true; valor: string | number | null } | { ok: false; erro: string } {
  if (!valor) return { ok: true, valor: null };
  switch (destino) {
    case "telefone":
    case "contato_telefone": {
      const tel = normalizarTelefone(valor);
      return tel ? { ok: true, valor: tel } : { ok: false, erro: `telefone inválido: ${valor.slice(0, 40)}` };
    }
    case "email":
    case "contato_email": {
      const email = normalizarEmail(valor);
      return email
        ? { ok: true, valor: email }
        : { ok: false, erro: `e-mail inválido: ${valor.slice(0, 60)}` };
    }
    case "valor": {
      const centavos = paraCentavos(valor);
      return centavos === null
        ? { ok: false, erro: `valor inválido: ${valor.slice(0, 30)}` }
        : { ok: true, valor: centavos };
    }
    case "previsao": {
      const data = lerData(valor);
      return data ? { ok: true, valor: data } : { ok: false, erro: `data inválida: ${valor.slice(0, 20)}` };
    }
    default:
      return { ok: true, valor: valor.slice(0, destino === "notas" ? 5000 : 200) };
  }
}

export function planejarImportacao(
  tabela: TabelaCsv,
  entidade: EntidadeImportavel,
  mapeamento: Mapeamento,
  defs: DefinicaoCampo[],
): LinhaPlanejada[] {
  const porChave = new Map(defs.map((d) => [d.chave, d]));
  return tabela.linhas.map((colunas, i): LinhaPlanejada => {
    const linha = i + 2; // linha 1 é o cabeçalho
    const fixos: Record<string, string | number | null> = {};
    const camposEntrada: Record<string, unknown> = {};
    for (const [indice, destino] of Object.entries(mapeamento)) {
      const valor = (colunas[Number(indice)] ?? "").trim();
      if (destino.startsWith("campo:")) {
        const def = porChave.get(destino.slice(6));
        if (!def) continue;
        const r = validarValor(def, valor);
        if (!r.ok) return { linha, ok: false, erro: `${def.rotulo} inválido: ${valor.slice(0, 40)}` };
        if (r.valor !== null) camposEntrada[def.chave] = r.valor;
      } else {
        const r = normalizarFixo(destino, valor);
        if (!r.ok) return { linha, ok: false, erro: r.erro };
        fixos[destino] = r.valor;
      }
    }
    if (!fixos[OBRIGATORIO[entidade]]) {
      return { linha, ok: false, erro: `${OBRIGATORIO[entidade]} vazio` };
    }
    return { linha, ok: true, fixos, campos: camposEntrada };
  });
}
