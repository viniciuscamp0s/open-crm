import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { CodigoErro } from "@/lib/erros";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { normalizarTelefone } from "@/lib/telefone";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { comEspaco } from "@/server/db/contexto";
import type { EstadoCanal } from "@/server/db/tipos";
import { log } from "@/server/log";
import { EvolutionErro, whatsapp, whatsappConfigurado } from "./evolution";

// Conexão do WhatsApp de um espaço (tela Configurações > WhatsApp). Chamada à Evolution nunca acontece
// dentro de transação do banco: grava, fecha a transação, depois chama.

export type SituacaoCanal = {
  configurado: boolean;
  canal: { instancia: string; estado: EstadoCanal; numero: string | null; ultimoEventoEm: Date | null } | null;
};

export function hashDoSegredo(segredo: string): string {
  return createHash("sha256").update(segredo).digest("hex");
}

export function codigoDoErroEvolution(erro: unknown): CodigoErro {
  if (!(erro instanceof EvolutionErro)) return "falha_interna";
  if (erro.motivo === "nao_configurado") return "whatsapp_nao_configurado";
  if (erro.motivo === "destino") return "destino_invalido";
  return "whatsapp_indisponivel";
}

function urlDoWebhook(instancia: string): string {
  const base = (process.env.OPEN_CRM_WEBHOOK_URL || process.env.APP_URL || "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
  return `${base}/api/whatsapp/webhook/${instancia}`;
}

export function situacaoDoCanal(ctx: Ctx): Promise<Resultado<SituacaoCanal>> {
  return rodar(ctx, "trabalhar", "whatsapp.situacao", async (trx) => {
    const c = await trx
      .selectFrom("canais_whatsapp")
      .select(["instancia", "estado", "numero", "ultimo_evento_em"])
      .where("workspace_id", "=", ctx.workspaceId)
      .executeTakeFirst();
    return ok({
      configurado: whatsappConfigurado(),
      canal: c
        ? {
            instancia: c.instancia,
            estado: c.estado,
            numero: c.numero,
            ultimoEventoEm: c.ultimo_evento_em ? new Date(c.ultimo_evento_em) : null,
          }
        : null,
    });
  });
}

const pedidoConexao = z.object({
  modo: z.enum(["qr", "codigo"]),
  numero: z.string().max(30).optional(),
});

export type RespostaConexao = { qr: string | null; codigo: string | null };

/**
 * Cria a instância na primeira vez, registra o webhook com um segredo novo (o antigo deixa de valer) e
 * pede o QR ou o código de pareamento. O segredo vai só para a Evolution; o banco guarda o hash.
 */
export async function conectarWhatsapp(ctx: Ctx, entrada: unknown): Promise<Resultado<RespostaConexao>> {
  const v = analisar(pedidoConexao, entrada);
  if (!v.ok) return v.resultado;
  let numero: string | undefined;
  if (v.data.modo === "codigo") {
    const n = normalizarTelefone(v.data.numero ?? "");
    if (!n) return falha("telefone_invalido", ["numero"]);
    numero = n;
  }
  if (!whatsappConfigurado()) return falha("whatsapp_nao_configurado");

  const segredo = randomBytes(32).toString("base64url");
  const preparo = await rodar(ctx, "configurar", "whatsapp.conectar", async (trx) => {
    const atual = await trx
      .selectFrom("canais_whatsapp")
      .select("instancia")
      .where("workspace_id", "=", ctx.workspaceId)
      .executeTakeFirst();
    if (atual) {
      await trx
        .updateTable("canais_whatsapp")
        .set({ segredo_webhook_hash: hashDoSegredo(segredo), estado: "conectando" })
        .where("workspace_id", "=", ctx.workspaceId)
        .execute();
      return ok({ instancia: atual.instancia, nova: false });
    }
    const instancia = `oc-${randomBytes(8).toString("hex")}`;
    await trx
      .insertInto("canais_whatsapp")
      .values({
        workspace_id: ctx.workspaceId,
        instancia,
        estado: "conectando",
        segredo_webhook_hash: hashDoSegredo(segredo),
      })
      .execute();
    return ok({ instancia, nova: true });
  });
  if (!preparo.ok) return preparo;

  const { instancia, nova } = preparo.data;
  const webhook = { url: urlDoWebhook(instancia), segredo };
  try {
    const cliente = whatsapp();
    if (nova) {
      await cliente.criarInstancia(instancia, webhook);
    } else {
      try {
        await cliente.definirWebhook(instancia, webhook);
      } catch (erro) {
        // A instância sumiu da Evolution (reinstalada, volume apagado): cria de novo com o mesmo nome.
        if (erro instanceof EvolutionErro && erro.status === 404) await cliente.criarInstancia(instancia, webhook);
        else throw erro;
      }
    }
    return ok(await cliente.conectar(instancia, numero));
  } catch (erro) {
    log.aviso("whatsapp", "conexao_falhou", { workspaceId: ctx.workspaceId, motivo: String(erro) });
    return falha(codigoDoErroEvolution(erro));
  }
}

/** Pergunta à Evolution o estado e o número e grava. A tela chama enquanto espera o celular parear. */
export async function atualizarEstado(ctx: Ctx): Promise<Resultado<SituacaoCanal>> {
  const atual = await situacaoDoCanal(ctx);
  if (!atual.ok || !atual.data.canal) return atual;
  const instancia = atual.data.canal.instancia;
  let estado: EstadoCanal;
  let numero: string | null = atual.data.canal.numero;
  try {
    estado = await whatsapp().estado(instancia);
    if (estado === "conectado") numero = (await whatsapp().numeroConectado(instancia)) ?? numero;
  } catch (erro) {
    return falha(codigoDoErroEvolution(erro));
  }
  await comEspaco(ctx, (trx) =>
    trx
      .updateTable("canais_whatsapp")
      .set({ estado, numero })
      .where("workspace_id", "=", ctx.workspaceId)
      .execute(),
  );
  return situacaoDoCanal(ctx);
}

export async function desconectarWhatsapp(ctx: Ctx): Promise<Resultado<null>> {
  const atual = await situacaoDoCanal(ctx);
  if (!atual.ok) return atual;
  if (!atual.data.canal) return ok(null);
  const permissao = await rodar(ctx, "configurar", "whatsapp.desconectar", async () => ok(null));
  if (!permissao.ok) return permissao;
  try {
    await whatsapp().desconectar(atual.data.canal.instancia);
  } catch (erro) {
    // Já desconectada do lado da Evolution: segue e marca aqui.
    if (!(erro instanceof EvolutionErro && erro.motivo === "recusado")) return falha(codigoDoErroEvolution(erro));
  }
  await comEspaco(ctx, (trx) =>
    trx
      .updateTable("canais_whatsapp")
      .set({ estado: "desconectado" })
      .where("workspace_id", "=", ctx.workspaceId)
      .execute(),
  );
  return ok(null);
}
