import { z } from "zod";
import { paraCentavos } from "@/lib/dinheiro";
import { normalizarTelefone } from "@/lib/telefone";
import { normalizarEmail } from "@/lib/texto";

// Peças de validação reaproveitadas pelas funções de CRM. Formulário manda texto; a API (etapa 3) manda
// JSON: os dois passam por aqui.

export const uuid = z.string().uuid();
export const uuidOpcional = z
  .union([z.string().uuid(), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

export const textoOpcional = (maximo: number) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => (typeof v === "string" && v.trim() ? v.trim() : null))
    .refine((v) => v === null || v.length <= maximo);

export const textoObrigatorio = (maximo: number) => z.string().trim().min(1).max(maximo);

export const telefoneOpcional = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (!v?.trim()) return null;
    const tel = normalizarTelefone(v);
    if (!tel) {
      ctx.addIssue({ code: "custom", message: "telefone_invalido" });
      return z.NEVER;
    }
    return tel;
  });

export const emailOpcional = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (!v) return null;
    const email = normalizarEmail(v);
    if (email === undefined) {
      ctx.addIssue({ code: "custom", message: "email_invalido" });
      return z.NEVER;
    }
    return email;
  });

export const centavos = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v === null || v === undefined || v === "") return 0;
    const c = paraCentavos(v);
    if (c === null) {
      ctx.addIssue({ code: "custom", message: "valor_invalido" });
      return z.NEVER;
    }
    return c;
  });

export const dataOpcional = z
  .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

export const busca = z.object({
  termo: z.string().max(100).optional().default(""),
  pagina: z.coerce.number().int().min(1).max(10_000).optional().default(1),
});

export const POR_PAGINA = 25;
