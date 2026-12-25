import "server-only";
import { z } from "zod";
import { diaNoFuso, situacaoDoTeto, type SituacaoDoTeto, ultimosDias } from "@/lib/sdr/gasto";
import { LIMITE_PERGUNTA_CARACTERES, LIMITE_PERGUNTAS } from "@/lib/sdr/perguntas";
import { LIMITE_BASE_CARACTERES } from "@/lib/sdr/prompt";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { normalizarTelefone } from "@/lib/telefone";
import { cifrar } from "@/server/cifra";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { uuid } from "@/server/crm/esquemas";
import type { ModoTeste, ProvedorIA } from "@/server/db/tipos";
import { fuso } from "@/server/follow-up/estado";
import { MODELO_PADRAO } from "./ia";

// Configuração do agente SDR e da base de conhecimento (tela Configurações > Agente SDR). A chave do
// provedor entra cifrada e nunca volta para a tela: só "chave salva" sim ou não.

export type ConfigSdrNaTela = {
  ligado: boolean;
  modo: ModoTeste;
  numerosTeste: string[];
  provedor: ProvedorIA;
  modelo: string;
  temChave: boolean;
  nomeAtendente: string;
  prompt: string;
  tetoTokensDia: number;
  perguntas: string[];
  hoje: SituacaoDoTeto;
  dias: { dia: string; tokens: number; chamadas: number }[];
  base: { id: string; tipo: "faq" | "pdf"; titulo: string; tamanho: number }[];
  baseCaracteres: number;
  baseCortada: boolean;
};

export function lerConfigSdr(ctx: Ctx, agora: Date = new Date()): Promise<Resultado<ConfigSdrNaTela>> {
  return rodar(ctx, "configurar", "sdr.ler", async (trx) => {
    const c = await trx.selectFrom("sdr_config").selectAll().where("workspace_id", "=", ctx.workspaceId).executeTakeFirst();
    const dias = ultimosDias(agora, fuso(), 7);
    const gastos = await trx
      .selectFrom("sdr_gasto")
      .select(["dia", "tokens_entrada", "tokens_saida", "chamadas"])
      .where("workspace_id", "=", ctx.workspaceId)
      .where("dia", "in", dias)
      .execute();
    const porDia = new Map(gastos.map((g) => [String(g.dia), g]));
    const base = await trx
      .selectFrom("sdr_base")
      .select(["id", "tipo", "titulo", (eb) => eb.fn<number>("length", ["conteudo"]).as("tamanho")])
      .where("workspace_id", "=", ctx.workspaceId)
      .orderBy("criado_em")
      .execute();
    const teto = c?.teto_tokens_dia ?? 200_000;
    const hoje = porDia.get(diaNoFuso(agora, fuso()));
    const baseCaracteres = base.reduce((s, b) => s + Number(b.tamanho) + b.titulo.length, 0);
    return ok({
      ligado: c?.ligado ?? false,
      modo: c?.modo ?? "teste",
      numerosTeste: c?.numeros_teste ?? [],
      provedor: c?.provedor ?? "groq",
      modelo: c?.modelo ?? MODELO_PADRAO.groq,
      temChave: !!c?.chave_cifrada,
      nomeAtendente: c?.nome_atendente ?? "",
      prompt: c?.prompt ?? "",
      tetoTokensDia: teto,
      perguntas: c?.perguntas ?? [],
      hoje: situacaoDoTeto(hoje?.tokens_entrada ?? 0, hoje?.tokens_saida ?? 0, teto),
      dias: dias.map((dia) => {
        const g = porDia.get(dia);
        return { dia, tokens: (g?.tokens_entrada ?? 0) + (g?.tokens_saida ?? 0), chamadas: g?.chamadas ?? 0 };
      }),
      base: base.map((b) => ({ id: b.id, tipo: b.tipo, titulo: b.titulo, tamanho: Number(b.tamanho) })),
      baseCaracteres,
      baseCortada: baseCaracteres > LIMITE_BASE_CARACTERES,
    });
  });
}

const dadosConfig = z.object({
  ligado: z.boolean(),
  modo: z.enum(["teste", "real"]),
  numerosTeste: z.string().max(2000).default(""),
  provedor: z.enum(["groq", "anthropic", "openai"]),
  modelo: z.string().trim().max(80).default(""),
  chave: z.string().trim().max(500).default(""),
  nomeAtendente: z.string().trim().max(80).default(""),
  prompt: z.string().max(20000).default(""),
  tetoTokensDia: z.coerce.number().int().min(1000).max(100_000_000),
  // Uma pergunta por linha.
  perguntas: z
    .string()
    .max(4000)
    .default("")
    .transform((t) => t.split("\n").map((l) => l.trim()).filter(Boolean))
    .pipe(z.array(z.string().max(LIMITE_PERGUNTA_CARACTERES)).max(LIMITE_PERGUNTAS)),
});

export function salvarConfigSdr(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "sdr.salvar", async (trx) => {
    const v = analisar(dadosConfig, entrada);
    if (!v.ok) return v.resultado;
    const d = v.data;
    const numeros: string[] = [];
    for (const parte of d.numerosTeste.split(/[,;\n]/).map((p) => p.trim()).filter(Boolean)) {
      const n = normalizarTelefone(parte);
      if (!n) return falha("telefone_invalido", ["numerosTeste"]);
      if (!numeros.includes(n)) numeros.push(n);
    }
    const modelo = d.modelo || MODELO_PADRAO[d.provedor];
    if (!/^[A-Za-z0-9._:-]{2,80}$/.test(modelo)) return falha("dados_invalidos", ["modelo"]);
    const valores = {
      ligado: d.ligado,
      modo: d.modo,
      numeros_teste: numeros,
      provedor: d.provedor,
      modelo,
      nome_atendente: d.nomeAtendente || null,
      prompt: d.prompt,
      teto_tokens_dia: d.tetoTokensDia,
      perguntas: d.perguntas,
      // Chave em branco no formulário = manter a que já está salva.
      ...(d.chave ? { chave_cifrada: cifrar(d.chave) } : {}),
    };
    await trx
      .insertInto("sdr_config")
      .values({ workspace_id: ctx.workspaceId, ...valores })
      .onConflict((oc) => oc.column("workspace_id").doUpdateSet(valores))
      .execute();
    return ok(null);
  });
}

const dadosFaq = z.object({
  pergunta: z.string().trim().min(1).max(300),
  resposta: z.string().trim().min(1).max(10000),
});

export function adicionarFaq(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string }>> {
  return rodar(ctx, "configurar", "sdr.faq", async (trx) => {
    const v = analisar(dadosFaq, entrada);
    if (!v.ok) return v.resultado;
    const r = await trx
      .insertInto("sdr_base")
      .values({ workspace_id: ctx.workspaceId, tipo: "faq", titulo: v.data.pergunta, conteudo: v.data.resposta })
      .returning("id")
      .executeTakeFirstOrThrow();
    return ok({ id: r.id });
  });
}

export const TETO_PDF_BYTES = 5 * 1024 * 1024;

/** Guarda o texto extraído de um PDF (a extração roda antes, em lerTextoDoPdf). */
export function adicionarDocumento(ctx: Ctx, titulo: string, texto: string): Promise<Resultado<{ id: string }>> {
  return rodar(ctx, "configurar", "sdr.pdf", async (trx) => {
    const conteudo = texto.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 200_000);
    if (conteudo.length < 20) return falha("pdf_invalido");
    const r = await trx
      .insertInto("sdr_base")
      .values({
        workspace_id: ctx.workspaceId,
        tipo: "pdf",
        titulo: titulo.trim().slice(0, 300) || "Documento",
        conteudo,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return ok({ id: r.id });
  });
}

export function excluirItemBase(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "sdr.base.excluir", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const r = await trx
      .deleteFrom("sdr_base")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    return Number(r.numDeletedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}

/** Texto de um PDF (com unpdf, sem rodar nada do arquivo). PDF digitalizado sem texto devolve vazio. */
export async function lerTextoDoPdf(bytes: Uint8Array): Promise<string> {
  if (bytes.byteLength > TETO_PDF_BYTES) return "";
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) return ""; // %PDF
  try {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    return typeof text === "string" ? text : "";
  } catch {
    return "";
  }
}
