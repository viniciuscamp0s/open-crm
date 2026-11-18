import "server-only";
import { z } from "zod";
import { camposFaltando } from "@/lib/campos";
import { PASSO, posicaoEntre, precisaRenumerar, renumerar } from "@/lib/kanban";
import { falha, ok, type Resultado } from "@/lib/resultado";
import type { Trx } from "@/server/db/contexto";
import type { Negocio } from "@/server/db/tipos";
import { analisar, type Ctx, rodar } from "./base";
import { obrigatoriosDaEtapa } from "./campos";
import { centavos, dataOpcional, textoObrigatorio, uuid, uuidOpcional } from "./esquemas";
import { type EventoComAutor, listarEventos, registrarEvento } from "./linha-do-tempo";

async function lerNegocio(trx: Trx, workspaceId: string, id: string): Promise<Negocio | undefined> {
  return trx
    .selectFrom("negocios")
    .selectAll()
    .where("workspace_id", "=", workspaceId)
    .where("id", "=", id)
    .executeTakeFirst();
}

export async function fimDaColuna(trx: Trx, workspaceId: string, etapaId: string): Promise<number> {
  const r = await trx
    .selectFrom("negocios")
    .select((eb) => eb.fn.max("posicao").as("max"))
    .where("workspace_id", "=", workspaceId)
    .where("etapa_id", "=", etapaId)
    .where("status", "=", "aberto")
    .executeTakeFirst();
  return r?.max === null || r?.max === undefined ? PASSO : Number(r.max) + PASSO;
}

/** Campos obrigatórios da etapa que faltam no negócio (rótulos, para a tela). */
async function faltamParaEtapa(
  trx: Trx,
  workspaceId: string,
  etapaId: string,
  campos: Record<string, unknown>,
): Promise<string[]> {
  const obrigatorios = await obrigatoriosDaEtapa(trx, workspaceId, etapaId);
  const faltando = new Set(camposFaltando(obrigatorios, campos));
  return obrigatorios.filter((o) => faltando.has(o.chave)).map((o) => o.rotulo);
}

const dadosNegocio = z.object({
  id: uuidOpcional,
  titulo: textoObrigatorio(200),
  valor: centavos,
  etapaId: uuidOpcional,
  contatoId: uuidOpcional,
  empresaId: uuidOpcional,
  responsavelId: z
    .union([z.string().max(100), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  previsaoFechamento: dataOpcional,
});

/** Cria (na etapa pedida ou na primeira do funil padrão) ou edita os dados do negócio. Etapa muda só por moverNegocio. */
export function salvarNegocio(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string }>> {
  return rodar(ctx, "trabalhar", "negocios.salvar", async (trx) => {
    const v = analisar(dadosNegocio, entrada);
    if (!v.ok) return v.resultado;
    const d = v.data;
    const dados = {
      titulo: d.titulo,
      valor_centavos: d.valor,
      contato_id: d.contatoId,
      empresa_id: d.empresaId,
      responsavel_id: d.responsavelId,
      previsao_fechamento: d.previsaoFechamento,
    };
    if (d.id) {
      const r = await trx
        .updateTable("negocios")
        .set(dados)
        .where("workspace_id", "=", ctx.workspaceId)
        .where("id", "=", d.id)
        .executeTakeFirst();
      return Number(r.numUpdatedRows) === 1 ? ok({ id: d.id }) : falha("nao_encontrado");
    }
    const etapa = d.etapaId
      ? await trx
          .selectFrom("etapas")
          .select(["id", "funil_id"])
          .where("workspace_id", "=", ctx.workspaceId)
          .where("id", "=", d.etapaId)
          .executeTakeFirst()
      : await trx
          .selectFrom("etapas as e")
          .innerJoin("funis as f", (j) =>
            j.onRef("f.id", "=", "e.funil_id").onRef("f.workspace_id", "=", "e.workspace_id"),
          )
          .select(["e.id", "e.funil_id"])
          .where("e.workspace_id", "=", ctx.workspaceId)
          .where("f.padrao", "=", true)
          .orderBy("e.posicao")
          .limit(1)
          .executeTakeFirst();
    if (!etapa) return falha("nao_encontrado");
    const faltam = await faltamParaEtapa(trx, ctx.workspaceId, etapa.id, {});
    if (faltam.length) return falha("campos_obrigatorios", faltam);
    const novo = await trx
      .insertInto("negocios")
      .values({
        ...dados,
        workspace_id: ctx.workspaceId,
        funil_id: etapa.funil_id,
        etapa_id: etapa.id,
        posicao: await fimDaColuna(trx, ctx.workspaceId, etapa.id),
        criado_por: ctx.userId,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await registrarEvento(trx, ctx.workspaceId, ctx.userId, {
      tipo: "negocio_criado",
      negocioId: novo.id,
      contatoId: d.contatoId,
      empresaId: d.empresaId,
      texto: d.titulo,
    });
    return ok({ id: novo.id });
  });
}

const movimento = z.object({
  id: uuid,
  etapaId: uuid,
  indice: z.coerce.number().int().min(0).max(100_000).optional(),
});

/**
 * Move o negócio para uma etapa (de qualquer funil) e para a posição `indice` da coluna (sem índice: fim).
 * Confere os campos obrigatórios da etapa de destino quando a etapa muda.
 */
export function moverNegocio(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "trabalhar", "negocios.mover", async (trx) => {
    const v = analisar(movimento, entrada);
    if (!v.ok) return v.resultado;
    const { id, etapaId, indice } = v.data;
    const negocio = await lerNegocio(trx, ctx.workspaceId, id);
    if (!negocio) return falha("nao_encontrado");
    if (negocio.status !== "aberto") return falha("negocio_fechado");
    const destino = await trx
      .selectFrom("etapas")
      .select(["id", "funil_id", "nome"])
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", etapaId)
      .executeTakeFirst();
    if (!destino) return falha("nao_encontrado");
    const mudouEtapa = destino.id !== negocio.etapa_id;
    if (mudouEtapa) {
      const faltam = await faltamParaEtapa(trx, ctx.workspaceId, destino.id, negocio.campos ?? {});
      if (faltam.length) return falha("campos_obrigatorios", faltam);
    }
    const coluna = async () =>
      trx
        .selectFrom("negocios")
        .select(["id", "posicao"])
        .where("workspace_id", "=", ctx.workspaceId)
        .where("etapa_id", "=", destino.id)
        .where("status", "=", "aberto")
        .where("id", "!=", id)
        .orderBy("posicao")
        .orderBy("id")
        .execute();
    let outros = await coluna();
    const i = Math.min(indice ?? outros.length, outros.length);
    let acima = outros[i - 1]?.posicao ?? null;
    let abaixo = outros[i]?.posicao ?? null;
    if (precisaRenumerar(acima, abaixo)) {
      for (const r of renumerar(outros.map((o) => o.id))) {
        await trx
          .updateTable("negocios")
          .set({ posicao: r.posicao })
          .where("workspace_id", "=", ctx.workspaceId)
          .where("id", "=", r.id)
          .execute();
      }
      outros = await coluna();
      acima = outros[i - 1]?.posicao ?? null;
      abaixo = outros[i]?.posicao ?? null;
    }
    await trx
      .updateTable("negocios")
      .set({ etapa_id: destino.id, funil_id: destino.funil_id, posicao: posicaoEntre(acima, abaixo) })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", id)
      .execute();
    if (mudouEtapa) {
      await registrarEvento(trx, ctx.workspaceId, ctx.userId, {
        tipo: "etapa_mudou",
        negocioId: id,
        contatoId: negocio.contato_id,
        empresaId: negocio.empresa_id,
        texto: destino.nome,
        dados: { de: negocio.etapa_id, para: destino.id },
      });
    }
    return ok(null);
  });
}

const fechamento = z.object({
  id: uuid,
  resultado: z.enum(["ganho", "perdido", "aberto"]),
  motivo: z.string().trim().max(500).optional().default(""),
});

/** Ganhar, perder (com motivo) ou reabrir. Reabrir volta o negócio para o fim da coluna da etapa dele. */
export function fecharNegocio(ctx: Ctx, entrada: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "trabalhar", "negocios.fechar", async (trx) => {
    const v = analisar(fechamento, entrada);
    if (!v.ok) return v.resultado;
    const { id, resultado, motivo } = v.data;
    const negocio = await lerNegocio(trx, ctx.workspaceId, id);
    if (!negocio) return falha("nao_encontrado");
    if (resultado === "perdido" && !motivo) return falha("motivo_obrigatorio");
    if (resultado === "ganho") {
      const faltam = await faltamParaEtapa(trx, ctx.workspaceId, negocio.etapa_id, negocio.campos ?? {});
      if (faltam.length) return falha("campos_obrigatorios", faltam);
    }
    if (resultado === negocio.status) return ok(null);
    await trx
      .updateTable("negocios")
      .set(
        resultado === "aberto"
          ? {
              status: "aberto",
              fechado_em: null,
              motivo_perda: null,
              posicao: await fimDaColuna(trx, ctx.workspaceId, negocio.etapa_id),
            }
          : {
              status: resultado,
              fechado_em: new Date(),
              motivo_perda: resultado === "perdido" ? motivo : null,
            },
      )
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", id)
      .execute();
    const tipo =
      resultado === "ganho"
        ? "negocio_ganho"
        : resultado === "perdido"
          ? "negocio_perdido"
          : "negocio_reaberto";
    await registrarEvento(trx, ctx.workspaceId, ctx.userId, {
      tipo,
      negocioId: id,
      contatoId: negocio.contato_id,
      empresaId: negocio.empresa_id,
      texto: resultado === "perdido" ? motivo : null,
    });
    return ok(null);
  });
}

export type DetalheNegocio = {
  negocio: Negocio;
  etapa: { id: string; nome: string; cor: string; funil_id: string };
  contato: { id: string; nome: string } | null;
  empresa: { id: string; nome: string } | null;
  eventos: EventoComAutor[];
};

export function obterNegocio(ctx: Ctx, id: unknown): Promise<Resultado<DetalheNegocio>> {
  return rodar(ctx, "trabalhar", "negocios.obter", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const negocio = await lerNegocio(trx, ctx.workspaceId, v.data);
    if (!negocio) return falha("nao_encontrado");
    const ws = ctx.workspaceId;
    const etapa = await trx
      .selectFrom("etapas")
      .select(["id", "nome", "cor", "funil_id"])
      .where("workspace_id", "=", ws)
      .where("id", "=", negocio.etapa_id)
      .executeTakeFirstOrThrow();
    const contato = negocio.contato_id
      ? ((await trx
          .selectFrom("contatos")
          .select(["id", "nome"])
          .where("workspace_id", "=", ws)
          .where("id", "=", negocio.contato_id)
          .executeTakeFirst()) ?? null)
      : null;
    const empresa = negocio.empresa_id
      ? ((await trx
          .selectFrom("empresas")
          .select(["id", "nome"])
          .where("workspace_id", "=", ws)
          .where("id", "=", negocio.empresa_id)
          .executeTakeFirst()) ?? null)
      : null;
    const eventos = await listarEventos(trx, ws, { negocioId: negocio.id });
    return ok({ negocio, etapa, contato, empresa, eventos });
  });
}

export function excluirNegocio(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "trabalhar", "negocios.excluir", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const r = await trx
      .deleteFrom("negocios")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    return Number(r.numDeletedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}
