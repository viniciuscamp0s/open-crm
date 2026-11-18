import { paraCentavos } from "./dinheiro";
import { normalizarTelefone } from "./telefone";
import { normalizarBusca, normalizarEmail } from "./texto";

// Campos personalizados: validação de valor por tipo e a regra "obrigatório nesta etapa".
// O valor guardado em `campos` (jsonb) já sai normalizado daqui: moeda em centavos, data "AAAA-MM-DD",
// telefone só dígitos, seleção pelo id da opção, sim/não como boolean.

export const TIPOS_DE_CAMPO = [
  "texto",
  "numero",
  "moeda",
  "data",
  "selecao",
  "sim_nao",
  "telefone",
  "email",
] as const;
export type TipoDeCampo = (typeof TIPOS_DE_CAMPO)[number];

export const ROTULO_DO_TIPO: Record<TipoDeCampo, string> = {
  texto: "Texto",
  numero: "Número",
  moeda: "Moeda (R$)",
  data: "Data",
  selecao: "Seleção",
  sim_nao: "Sim ou não",
  telefone: "Telefone",
  email: "E-mail",
};

export type DefinicaoCampo = {
  id: string;
  chave: string;
  rotulo: string;
  tipo: TipoDeCampo;
  opcoes: { id: string; rotulo: string }[];
};

export type ValidacaoValor = { ok: true; valor: unknown } | { ok: false };

/** Texto vazio, null e undefined apagam o valor (resultado `null`). */
export function validarValor(def: DefinicaoCampo, entrada: unknown): ValidacaoValor {
  if (entrada === null || entrada === undefined || (typeof entrada === "string" && entrada.trim() === "")) {
    return { ok: true, valor: null };
  }
  const texto = typeof entrada === "string" ? entrada.trim() : String(entrada);
  switch (def.tipo) {
    case "texto":
      return texto.length <= 2000 ? { ok: true, valor: texto } : { ok: false };
    case "numero": {
      const numero =
        typeof entrada === "number" ? entrada : Number(texto.replace(/\./g, "").replace(",", "."));
      return Number.isFinite(numero) ? { ok: true, valor: numero } : { ok: false };
    }
    case "moeda": {
      const centavos = typeof entrada === "number" ? Math.round(entrada) : paraCentavos(texto);
      return centavos === null ? { ok: false } : { ok: true, valor: centavos };
    }
    case "data":
      return dataValida(texto) ? { ok: true, valor: texto } : { ok: false };
    case "selecao": {
      const opcao = def.opcoes.find(
        (o) => o.id === texto || normalizarBusca(o.rotulo) === normalizarBusca(texto),
      );
      return opcao ? { ok: true, valor: opcao.id } : { ok: false };
    }
    case "sim_nao": {
      if (typeof entrada === "boolean") return { ok: true, valor: entrada };
      const t = normalizarBusca(texto);
      if (["sim", "s", "true", "1", "on"].includes(t)) return { ok: true, valor: true };
      if (["nao", "n", "false", "0", "off"].includes(t)) return { ok: true, valor: false };
      return { ok: false };
    }
    case "telefone": {
      const tel = normalizarTelefone(texto);
      return tel ? { ok: true, valor: tel } : { ok: false };
    }
    case "email": {
      const email = normalizarEmail(texto);
      return email ? { ok: true, valor: email } : { ok: false };
    }
  }
}

function dataValida(texto: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!m) return false;
  const data = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return data.toISOString().slice(0, 10) === texto;
}

/** Aplica um conjunto de valores digitados sobre os atuais. Devolve os novos valores ou as chaves inválidas. */
export function aplicarValores(
  defs: DefinicaoCampo[],
  atuais: Record<string, unknown>,
  entrada: Record<string, unknown>,
): { ok: true; valores: Record<string, unknown> } | { ok: false; invalidos: string[] } {
  const valores = { ...atuais };
  const invalidos: string[] = [];
  for (const def of defs) {
    if (!(def.chave in entrada)) continue;
    const r = validarValor(def, entrada[def.chave]);
    if (!r.ok) invalidos.push(def.chave);
    else if (r.valor === null) delete valores[def.chave];
    else valores[def.chave] = r.valor;
  }
  return invalidos.length ? { ok: false, invalidos } : { ok: true, valores };
}

/** Chaves obrigatórias da etapa que estão vazias. Lista vazia = pode entrar na etapa. */
export function camposFaltando(
  obrigatorios: { chave: string }[],
  valores: Record<string, unknown>,
): string[] {
  return obrigatorios
    .filter(({ chave }) => {
      const v = valores[chave];
      return v === null || v === undefined || (typeof v === "string" && v.trim() === "");
    })
    .map(({ chave }) => chave);
}

/** "Origem do lead" → "origem_do_lead" (a chave nasce do rótulo e nunca muda depois). */
export function chaveDoRotulo(rotulo: string): string {
  const base = normalizarBusca(rotulo)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return /^[a-z]/.test(base) ? base : `campo_${base}`.slice(0, 40);
}

export function exibirValor(def: DefinicaoCampo, valor: unknown): string {
  if (valor === null || valor === undefined) return "";
  switch (def.tipo) {
    case "moeda":
      return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
        Number(valor) / 100,
      );
    case "data": {
      const [a, m, d] = String(valor).split("-");
      return `${d}/${m}/${a}`;
    }
    case "selecao":
      return def.opcoes.find((o) => o.id === valor)?.rotulo ?? "";
    case "sim_nao":
      return valor ? "Sim" : "Não";
    default:
      return String(valor);
  }
}
