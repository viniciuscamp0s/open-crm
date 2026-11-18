import { normalizarTelefone } from "./telefone";
import { normalizarEmail } from "./texto";

// Link de entrada de lead (docs/api.md): formulário de site, n8n, Zapier mandam campos com nomes
// variados. Aqui eles viram um lead só, com validação. Regra pura.

export const CAMPO_ARMADILHA = "_site";

const ALIASES = {
  nome: ["nome", "name", "full_name", "nome_completo", "fullname", "first_name"],
  sobrenome: ["sobrenome", "last_name", "lastname"],
  telefone: ["telefone", "phone", "whatsapp", "celular", "tel", "phone_number", "fone"],
  email: ["email", "e-mail", "mail", "email_address"],
  empresa: ["empresa", "company", "company_name"],
  mensagem: ["mensagem", "message", "comentario", "observacao", "obs"],
  origem: ["origem", "source", "utm_source"],
} as const;

const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;

export type LeadRecebido = {
  nome: string;
  telefone: string | null;
  email: string | null;
  empresa: string | null;
  mensagem: string | null;
  origem: string | null;
  utm: Partial<Record<(typeof UTM)[number], string>>;
};

export type LeituraLead =
  | { ok: true; lead: LeadRecebido }
  | { ok: false; motivo: "armadilha" | "sem_contato" | "telefone_invalido" | "email_invalido" };

function pegar(corpo: Record<string, unknown>, nomes: readonly string[], max: number): string | null {
  const minusculo = new Map(Object.entries(corpo).map(([k, v]) => [k.toLowerCase(), v]));
  for (const n of nomes) {
    const v = minusculo.get(n);
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, max);
    if (typeof v === "number") return String(v).slice(0, max);
  }
  return null;
}

/** Corpo do pedido (JSON ou formulário já convertido em objeto) → lead. Precisa de telefone ou e-mail. */
export function lerLead(corpo: Record<string, unknown>): LeituraLead {
  if (pegar(corpo, [CAMPO_ARMADILHA], 200)) return { ok: false, motivo: "armadilha" };
  const telBruto = pegar(corpo, ALIASES.telefone, 40);
  const emailBruto = pegar(corpo, ALIASES.email, 200);
  if (!telBruto && !emailBruto) return { ok: false, motivo: "sem_contato" };
  const telefone = telBruto ? normalizarTelefone(telBruto) : null;
  if (telBruto && !telefone) return { ok: false, motivo: "telefone_invalido" };
  const email = emailBruto ? normalizarEmail(emailBruto) : null;
  if (emailBruto && !email) return { ok: false, motivo: "email_invalido" };
  const primeiro = pegar(corpo, ALIASES.nome, 150);
  const sobrenome = pegar(corpo, ALIASES.sobrenome, 50);
  const nome =
    [primeiro, sobrenome].filter(Boolean).join(" ").slice(0, 200) || email?.split("@")[0] || telBruto || "Lead";
  const utm: LeadRecebido["utm"] = {};
  for (const u of UTM) {
    const v = pegar(corpo, [u], 200);
    if (v) utm[u] = v;
  }
  return {
    ok: true,
    lead: {
      nome,
      telefone,
      email: email ?? null,
      empresa: pegar(corpo, ALIASES.empresa, 200),
      mensagem: pegar(corpo, ALIASES.mensagem, 2000),
      origem: pegar(corpo, ALIASES.origem, 100),
      utm,
    },
  };
}
