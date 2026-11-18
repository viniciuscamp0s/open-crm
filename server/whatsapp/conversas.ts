import "server-only";
import { z } from "zod";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { escaparLike, normalizarBusca } from "@/lib/texto";
import { analisar, type Ctx, rodar } from "@/server/crm/base";
import { uuid } from "@/server/crm/esquemas";
import { registrarEvento } from "@/server/crm/linha-do-tempo";
import type { AutorMensagem, StatusMensagem, TipoMensagem } from "@/server/db/tipos";
import { pararFollowUp, reiniciarFollowUp } from "@/server/follow-up/estado";
import { despachar, prepararSaida } from "./envio";

// Caixa de entrada (tela Conversas): lista, conversa aberta, envio pela equipe e os controles de
// atendimento (assumir, devolver ao SDR, pausar o SDR nesta conversa).

export type ItemDaCaixa = {
  id: string;
  contatoId: string;
  nome: string;
  telefone: string | null;
  previa: string | null;
  ultimaMensagemEm: Date | null;
  naoLidas: number;
  humano: boolean;
  pausado: boolean;
  saiu: boolean;
};

export type MensagemNaTela = {
  id: string;
  direcao: "entrada" | "saida";
  autor: AutorMensagem;
  autorNome: string | null;
  tipo: TipoMensagem;
  texto: string | null;
  status: StatusMensagem;
  erro: string | null;
  criadoEm: Date;
};

export type ConversaAberta = ItemDaCaixa & {
  mensagens: MensagemNaTela[];
  followUp: { fase: string; proximoEm: Date | null; motivo: string | null } | null;
};

const LIMITE_LISTA = 100;
const LIMITE_MENSAGENS = 200;

export function listarConversas(ctx: Ctx, entrada: { busca?: string } = {}): Promise<Resultado<ItemDaCaixa[]>> {
  return rodar(ctx, "trabalhar", "conversas.listar", async (trx) => {
    let q = trx
      .selectFrom("conversas as v")
      .innerJoin("contatos as c", (j) => j.onRef("c.id", "=", "v.contato_id").onRef("c.workspace_id", "=", "v.workspace_id"))
      .select([
        "v.id",
        "v.contato_id",
        "c.nome",
        "c.telefone",
        "v.ultima_previa",
        "v.ultima_mensagem_em",
        "v.nao_lidas",
        "v.humano_desde",
        "v.sdr_pausado",
        "v.saiu_em",
      ])
      .where("v.workspace_id", "=", ctx.workspaceId);
    const busca = normalizarBusca(entrada.busca ?? "");
    if (busca) {
      const digitos = busca.replace(/\D/g, "");
      q = q.where((eb) =>
        eb.or([
          eb("c.nome_busca", "like", `%${escaparLike(busca)}%`),
          ...(digitos.length >= 4 ? [eb("c.telefone", "like", `%${digitos}%`)] : []),
        ]),
      );
    }
    const linhas = await q.orderBy("v.ultima_mensagem_em", (o) => o.desc().nullsLast()).limit(LIMITE_LISTA).execute();
    return ok(
      linhas.map((l) => ({
        id: l.id,
        contatoId: l.contato_id,
        nome: l.nome,
        telefone: l.telefone,
        previa: l.ultima_previa,
        ultimaMensagemEm: l.ultima_mensagem_em ? new Date(l.ultima_mensagem_em) : null,
        naoLidas: l.nao_lidas,
        humano: !!l.humano_desde,
        pausado: l.sdr_pausado,
        saiu: !!l.saiu_em,
      })),
    );
  });
}

/** Abre a conversa e zera as não lidas. */
export function abrirConversa(ctx: Ctx, id: string): Promise<Resultado<ConversaAberta>> {
  return rodar(ctx, "trabalhar", "conversas.abrir", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const lista = await trx
      .selectFrom("conversas as v")
      .innerJoin("contatos as c", (j) => j.onRef("c.id", "=", "v.contato_id").onRef("c.workspace_id", "=", "v.workspace_id"))
      .leftJoin("follow_ups as f", (j) => j.onRef("f.conversa_id", "=", "v.id").onRef("f.workspace_id", "=", "v.workspace_id"))
      .select([
        "v.id",
        "v.contato_id",
        "c.nome",
        "c.telefone",
        "v.ultima_previa",
        "v.ultima_mensagem_em",
        "v.nao_lidas",
        "v.humano_desde",
        "v.sdr_pausado",
        "v.saiu_em",
        "f.fase",
        "f.proximo_em",
        "f.motivo_parada",
      ])
      .where("v.workspace_id", "=", ctx.workspaceId)
      .where("v.id", "=", v.data)
      .executeTakeFirst();
    if (!lista) return falha("nao_encontrado");
    const mensagens = await trx
      .selectFrom("mensagens as m")
      .leftJoin("user as u", "u.id", "m.autor_id")
      .select(["m.id", "m.direcao", "m.autor", "u.name as autor_nome", "m.tipo", "m.texto", "m.status", "m.erro", "m.criado_em"])
      .where("m.workspace_id", "=", ctx.workspaceId)
      .where("m.conversa_id", "=", v.data)
      .orderBy("m.criado_em", "desc")
      .limit(LIMITE_MENSAGENS)
      .execute();
    if (lista.nao_lidas > 0) {
      await trx
        .updateTable("conversas")
        .set({ nao_lidas: 0 })
        .where("workspace_id", "=", ctx.workspaceId)
        .where("id", "=", v.data)
        .execute();
    }
    return ok({
      id: lista.id,
      contatoId: lista.contato_id,
      nome: lista.nome,
      telefone: lista.telefone,
      previa: lista.ultima_previa,
      ultimaMensagemEm: lista.ultima_mensagem_em ? new Date(lista.ultima_mensagem_em) : null,
      naoLidas: 0,
      humano: !!lista.humano_desde,
      pausado: lista.sdr_pausado,
      saiu: !!lista.saiu_em,
      followUp: lista.fase
        ? { fase: lista.fase, proximoEm: lista.proximo_em ? new Date(lista.proximo_em) : null, motivo: lista.motivo_parada }
        : null,
      mensagens: mensagens.reverse().map((m) => ({
        id: m.id,
        direcao: m.direcao,
        autor: m.autor,
        autorNome: m.autor_nome,
        tipo: m.tipo,
        texto: m.texto,
        status: m.status,
        erro: m.erro,
        criadoEm: new Date(m.criado_em),
      })),
    });
  });
}

const pedidoEnvio = z.object({ conversaId: uuid, texto: z.string().max(4000) });

/**
 * A equipe envia pela tela. Com o SDR ligado, quem escreve assume a conversa (o SDR para de falar nela);
 * com o SDR desligado, a mensagem recomeça o follow-up como qualquer mensagem nossa.
 */
export async function enviarComoEquipe(
  ctx: Ctx,
  entrada: unknown,
  agora: Date = new Date(),
): Promise<Resultado<{ mensagemId: string; enviada: boolean }>> {
  const preparo = await rodar(ctx, "trabalhar", "conversas.enviar", async (trx) => {
    const v = analisar(pedidoEnvio, entrada);
    if (!v.ok) return v.resultado;
    const texto = v.data.texto.trim();
    if (!texto) return falha("mensagem_vazia", ["texto"]);
    const conversa = await trx
      .selectFrom("conversas")
      .select(["humano_desde", "saiu_em"])
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data.conversaId)
      .executeTakeFirst();
    if (!conversa) return falha("nao_encontrado");
    const canal = await trx
      .selectFrom("canais_whatsapp")
      .select("estado")
      .where("workspace_id", "=", ctx.workspaceId)
      .executeTakeFirst();
    if (canal?.estado !== "conectado") return falha("whatsapp_desconectado");
    const sdr = await trx
      .selectFrom("sdr_config")
      .select("ligado")
      .where("workspace_id", "=", ctx.workspaceId)
      .executeTakeFirst();
    const mensagemId = await prepararSaida(trx, ctx.workspaceId, v.data.conversaId, texto, "humano", agora, ctx.userId);
    if (sdr?.ligado && !conversa.humano_desde) {
      await trx
        .updateTable("conversas")
        .set({ humano_desde: agora })
        .where("workspace_id", "=", ctx.workspaceId)
        .where("id", "=", v.data.conversaId)
        .execute();
      await pararFollowUp(trx, ctx.workspaceId, v.data.conversaId, "humano");
    } else if (!conversa.humano_desde && !conversa.saiu_em) {
      await reiniciarFollowUp(trx, ctx.workspaceId, v.data.conversaId, agora);
    }
    return ok({ mensagemId });
  });
  if (!preparo.ok) return preparo;
  const envio = await despachar(ctx.workspaceId, preparo.data.mensagemId);
  return ok({ mensagemId: preparo.data.mensagemId, enviada: envio.ok });
}

const pedidoControle = z.object({
  conversaId: uuid,
  acao: z.enum(["assumir", "devolver", "pausar", "retomar"]),
});

export function controlarConversa(ctx: Ctx, entrada: unknown, agora: Date = new Date()): Promise<Resultado<null>> {
  return rodar(ctx, "trabalhar", "conversas.controlar", async (trx) => {
    const v = analisar(pedidoControle, entrada);
    if (!v.ok) return v.resultado;
    const { conversaId, acao } = v.data;
    const mudanca =
      acao === "assumir"
        ? { humano_desde: agora }
        : acao === "devolver"
          ? { humano_desde: null }
          : { sdr_pausado: acao === "pausar" };
    const r = await trx
      .updateTable("conversas")
      .set(mudanca)
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", conversaId)
      .returning("contato_id")
      .executeTakeFirst();
    if (!r) return falha("nao_encontrado");
    if (acao === "assumir") await pararFollowUp(trx, ctx.workspaceId, conversaId, "humano");
    if (acao === "assumir" || acao === "devolver") {
      await registrarEvento(trx, ctx.workspaceId, ctx.userId, {
        tipo: acao === "assumir" ? "humano_assumiu" : "devolvida_ao_sdr",
        texto: acao === "assumir" ? "Atendimento humano assumiu a conversa" : "Conversa devolvida ao SDR",
        contatoId: r.contato_id,
      });
    }
    return ok(null);
  });
}
