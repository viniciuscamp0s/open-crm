import "server-only";
import { z } from "zod";
import { LIMITES, type Passo } from "@/lib/follow-up/textos";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { normalizarTelefone } from "@/lib/telefone";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import type { ModoTeste } from "@/server/db/tipos";
import { lerConfigFollowUp } from "./estado";

// Configuração do follow-up e da nutrição (tela Configurações > Follow-up).

export type ConfigFollowUpNaTela = {
  ligado: boolean;
  modo: ModoTeste;
  numeroTeste: string | null;
  passos: Passo[];
  nutricaoLigada: boolean;
  nutricao: string[];
  contagem: { cadencia: number; nutricao: number; parado: number };
};

export function lerConfigFollowUpNaTela(ctx: Ctx): Promise<Resultado<ConfigFollowUpNaTela>> {
  return rodar(ctx, "configurar", "followup.ler", async (trx) => {
    const c = await lerConfigFollowUp(trx, ctx.workspaceId);
    const contagem = { cadencia: 0, nutricao: 0, parado: 0 };
    const linhas = await trx
      .selectFrom("follow_ups")
      .select(["fase", (eb) => eb.fn.countAll<number>().as("total")])
      .where("workspace_id", "=", ctx.workspaceId)
      .groupBy("fase")
      .execute();
    for (const l of linhas) contagem[l.fase] = Number(l.total);
    return ok({ ...c, contagem });
  });
}

const passo = z.object({
  esperaMin: z.number().int().min(LIMITES.esperaMinMin).max(LIMITES.esperaMaxMin),
  texto: z.string().trim().min(1).max(LIMITES.texto),
});

const dados = z.object({
  ligado: z.boolean(),
  modo: z.enum(["teste", "real"]),
  numeroTeste: z.string().max(30).default(""),
  passos: z.array(passo).max(LIMITES.passos),
  nutricaoLigada: z.boolean(),
  nutricao: z.array(z.string().trim().min(1).max(LIMITES.texto)).max(LIMITES.nutricao),
});

export function salvarConfigFollowUp(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "followup.salvar", async (trx) => {
    const v = analisar(dados, entrada);
    if (!v.ok) return falha("passos_invalidos", v.resultado.ok ? undefined : v.resultado.error.campos);
    const d = v.data;
    let numero: string | null = null;
    if (d.numeroTeste.trim()) {
      numero = normalizarTelefone(d.numeroTeste);
      if (!numero) return falha("telefone_invalido", ["numeroTeste"]);
    }
    // Ligar em modo teste sem número de teste não envia nada para ninguém: melhor avisar já.
    if (d.ligado && d.modo === "teste" && !numero) return falha("dados_invalidos", ["numeroTeste"]);
    const valores = {
      ligado: d.ligado,
      modo: d.modo,
      numero_teste: numero,
      passos: JSON.stringify(d.passos),
      nutricao_ligada: d.nutricaoLigada,
      nutricao: JSON.stringify(d.nutricao),
    };
    await trx
      .insertInto("follow_up_config")
      .values({ workspace_id: ctx.workspaceId, ...valores })
      .onConflict((oc) => oc.column("workspace_id").doUpdateSet(valores))
      .execute();
    return ok(null);
  });
}
