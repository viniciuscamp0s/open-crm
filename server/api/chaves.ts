import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { lerChave, montarChave } from "@/lib/api/chave";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { textoObrigatorio, uuid } from "@/server/crm/esquemas";
import { sistema } from "@/server/db/contexto";

// Chaves da API v1 (docs/api.md). Uma chave pertence a um espaço; o segredo aparece só na criação e no
// banco fica o sha256. A conferência acha a chave pelo prefixo e compara o hash em tempo constante.
// Quem usa a chave age como "membro" (trabalha no CRM, não configura nem exporta).

const hash = (segredo: string) => createHash("sha256").update(segredo).digest("hex");

export type ChaveNaTela = {
  id: string;
  nome: string;
  prefixo: string;
  criado_em: Date;
  ultimo_uso_em: Date | string | null;
  revogada_em: Date | string | null;
};

export function listarChaves(ctx: Ctx): Promise<Resultado<ChaveNaTela[]>> {
  return rodar(ctx, "configurar", "api.listar_chaves", async (trx) =>
    ok(
      await trx
        .selectFrom("chaves_api")
        .select(["id", "nome", "prefixo", "criado_em", "ultimo_uso_em", "revogada_em"])
        .where("workspace_id", "=", ctx.workspaceId)
        .orderBy("criado_em", "desc")
        .execute(),
    ),
  );
}

/** Cria a chave e devolve o texto completo, que nunca mais aparece. */
export function criarChave(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string; chave: string }>> {
  return rodar(ctx, "configurar", "api.criar_chave", async (trx) => {
    const v = analisar(z.object({ nome: textoObrigatorio(80) }), entrada);
    if (!v.ok) return v.resultado;
    const prefixo = randomBytes(6).toString("hex");
    const segredo = randomBytes(32).toString("base64url");
    const nova = await trx
      .insertInto("chaves_api")
      .values({
        workspace_id: ctx.workspaceId,
        nome: v.data.nome,
        prefixo,
        segredo_hash: hash(segredo),
        criado_por: ctx.userId,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return ok({ id: nova.id, chave: montarChave(prefixo, segredo) });
  });
}

export function revogarChave(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "configurar", "api.revogar_chave", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return v.resultado;
    const r = await trx
      .updateTable("chaves_api")
      .set({ revogada_em: new Date() })
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .where("revogada_em", "is", null)
      .executeTakeFirst();
    return Number(r.numUpdatedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}

const HASH_VAZIO = "0".repeat(64);

/** Chave do pedido → contexto do espaço. Chave desconhecida, errada ou revogada: a mesma resposta. */
export async function autenticarChave(
  bruta: string | null,
  agora: Date = new Date(),
): Promise<Resultado<{ ctx: Ctx; chaveId: string }>> {
  const lida = lerChave(bruta);
  const linha = lida
    ? await sistema()
        .selectFrom("chaves_api")
        .select(["id", "workspace_id", "segredo_hash", "revogada_em", "ultimo_uso_em"])
        .where("prefixo", "=", lida.prefixo)
        .executeTakeFirst()
    : undefined;
  const esperado = Buffer.from(linha?.segredo_hash ?? HASH_VAZIO, "hex");
  const recebido = Buffer.from(hash(lida?.segredo ?? ""), "hex");
  const confere = timingSafeEqual(esperado, recebido) && !!linha && !linha.revogada_em;
  if (!linha || !confere) return falha("nao_autenticado");
  // Marca o último uso no máximo uma vez por minuto (não escreve no banco a cada pedido).
  const ultimo = linha.ultimo_uso_em ? new Date(linha.ultimo_uso_em).getTime() : 0;
  if (agora.getTime() - ultimo > 60_000) {
    await sistema().updateTable("chaves_api").set({ ultimo_uso_em: agora }).where("id", "=", linha.id).execute();
  }
  return ok({ ctx: { workspaceId: linha.workspace_id, userId: null, papel: "membro" }, chaveId: linha.id });
}
