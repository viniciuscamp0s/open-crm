import "server-only";
import { pediuParaSair } from "@/lib/follow-up/textos";
import { recusaExplicita } from "@/lib/sdr/recusa";
import { formatarTelefone } from "@/lib/telefone";
import { normalizarBusca } from "@/lib/texto";
import type { MensagemRecebida } from "@/lib/whatsapp/evento";
import { registrarEvento } from "@/server/crm/linha-do-tempo";
import { comEspaco, type Trx } from "@/server/db/contexto";
import { emitirEvento } from "@/server/eventos/emitir";
import { enfileirar } from "@/server/fila/fila";
import { pararFollowUp, reiniciarFollowUp } from "@/server/follow-up/estado";

// Grava uma mensagem que chegou pelo webhook, numa transação só (docs/canais.md):
// contato e conversa (cria se for a primeira vez), a mensagem (idempotente pelo id do WhatsApp), o
// follow-up parado quando o contato responde, o pedido de saída e a tarefa do SDR. Se algo falha, nada
// fica pela metade.

export const TIPO_SDR = "sdr.responder";
/** Espera antes do SDR responder: quem manda três mensagens seguidas recebe uma resposta só. */
export const ESPERA_SDR_MS = 6_000;
const ECO_JANELA_MS = 5 * 60_000;

export type ResultadoEntrada = { gravada: boolean; conversaId: string | null; motivo?: string };

const previa = (m: MensagemRecebida) => (m.texto ?? `[${m.tipo}]`).replace(/\s+/g, " ").slice(0, 200);

async function acharOuCriarConversa(
  trx: Trx,
  workspaceId: string,
  m: MensagemRecebida,
): Promise<{ id: string; contatoId: string; nova: boolean; saiu: boolean; humano: boolean; pausado: boolean }> {
  const colunas = ["v.id", "v.contato_id", "v.saiu_em", "v.humano_desde", "v.sdr_pausado", "v.jid"] as const;
  // 1. Pela conversa (mesmo endereço). 2. Pelo telefone do contato (o mesmo contato pode aparecer como
  // número e, depois, como lid com o número junto). 3. Cria.
  let conversa = await trx
    .selectFrom("conversas as v")
    .select(colunas)
    .where("v.workspace_id", "=", workspaceId)
    .where("v.jid", "=", m.jid)
    .executeTakeFirst();
  let contatoId = conversa?.contato_id ?? null;
  if (!conversa && m.telefone) {
    const contato = await trx
      .selectFrom("contatos")
      .select("id")
      .where("workspace_id", "=", workspaceId)
      .where("telefone", "=", m.telefone)
      .executeTakeFirst();
    contatoId = contato?.id ?? null;
    if (contatoId) {
      conversa = await trx
        .selectFrom("conversas as v")
        .select(colunas)
        .where("v.workspace_id", "=", workspaceId)
        .where("v.contato_id", "=", contatoId)
        .executeTakeFirst();
      // Conversa antiga por lid que agora revelou o número: o endereço de número é melhor para enviar.
      if (conversa?.jid.endsWith("@lid") && m.jid.endsWith("@s.whatsapp.net")) {
        await trx
          .updateTable("conversas")
          .set({ jid: m.jid })
          .where("workspace_id", "=", workspaceId)
          .where("id", "=", conversa.id)
          .execute();
      }
    }
  }
  if (conversa) {
    return {
      id: conversa.id,
      contatoId: conversa.contato_id,
      nova: false,
      saiu: !!conversa.saiu_em,
      humano: !!conversa.humano_desde,
      pausado: conversa.sdr_pausado,
    };
  }
  if (!contatoId) {
    const nome = m.nome || (m.telefone ? formatarTelefone(m.telefone) : "Contato do WhatsApp");
    const criado = await trx
      .insertInto("contatos")
      .values({
        workspace_id: workspaceId,
        nome,
        nome_busca: normalizarBusca(nome),
        telefone: m.telefone,
        origem: "whatsapp",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    contatoId = criado.id;
    await registrarEvento(trx, workspaceId, null, { tipo: "contato_criado", contatoId, dados: { origem: "whatsapp" } });
  }
  const nova = await trx
    .insertInto("conversas")
    .values({ workspace_id: workspaceId, contato_id: contatoId, jid: m.jid })
    .returning("id")
    .executeTakeFirstOrThrow();
  await registrarEvento(trx, workspaceId, null, {
    tipo: "conversa_iniciada",
    texto: "Conversa de WhatsApp iniciada",
    contatoId,
  });
  return { id: nova.id, contatoId, nova: true, saiu: false, humano: false, pausado: false };
}

async function sdrLigado(trx: Trx, workspaceId: string): Promise<boolean> {
  const c = await trx
    .selectFrom("sdr_config")
    .select("ligado")
    .where("workspace_id", "=", workspaceId)
    .executeTakeFirst();
  return c?.ligado ?? false;
}

/** Mensagem que saiu do próprio aparelho: eco de um envio do CRM, ou alguém da equipe escrevendo no celular. */
async function registrarSaidaDoAparelho(
  trx: Trx,
  workspaceId: string,
  m: MensagemRecebida,
  agora: Date,
): Promise<ResultadoEntrada> {
  const jaExiste = await trx
    .selectFrom("mensagens")
    .select("conversa_id")
    .where("workspace_id", "=", workspaceId)
    .where("id_externo", "=", m.idExterno)
    .executeTakeFirst();
  if (jaExiste) return { gravada: false, conversaId: jaExiste.conversa_id, motivo: "duplicada" };

  const conversa = await acharOuCriarConversa(trx, workspaceId, m);
  // Eco: o CRM acabou de mandar este texto e ainda não recebeu o id de volta da Evolution.
  const eco = await trx
    .selectFrom("mensagens")
    .select("id")
    .where("workspace_id", "=", workspaceId)
    .where("conversa_id", "=", conversa.id)
    .where("direcao", "=", "saida")
    .where("id_externo", "is", null)
    .where("texto", "=", m.texto)
    .where("criado_em", ">", new Date(agora.getTime() - ECO_JANELA_MS))
    .orderBy("criado_em", "desc")
    .limit(1)
    .executeTakeFirst();
  if (eco) {
    await trx
      .updateTable("mensagens")
      .set({ id_externo: m.idExterno })
      .where("workspace_id", "=", workspaceId)
      .where("id", "=", eco.id)
      .execute();
    return { gravada: false, conversaId: conversa.id, motivo: "eco" };
  }

  await trx
    .insertInto("mensagens")
    .values({
      workspace_id: workspaceId,
      conversa_id: conversa.id,
      direcao: "saida",
      autor: "humano",
      tipo: m.tipo,
      texto: m.texto,
      id_externo: m.idExterno,
      status: "enviada",
    })
    .execute();
  // Com o SDR ligado, alguém da equipe escrevendo pelo celular assume a conversa (o SDR para de falar).
  const assumir = !conversa.humano && (await sdrLigado(trx, workspaceId));
  await trx
    .updateTable("conversas")
    .set({
      ultima_mensagem_em: agora,
      ultima_previa: previa(m),
      ...(assumir ? { humano_desde: agora } : {}),
    })
    .where("workspace_id", "=", workspaceId)
    .where("id", "=", conversa.id)
    .execute();
  if (assumir || conversa.humano) await pararFollowUp(trx, workspaceId, conversa.id, "humano");
  else await reiniciarFollowUp(trx, workspaceId, conversa.id, agora);
  return { gravada: true, conversaId: conversa.id };
}

export function registrarMensagem(
  workspaceId: string,
  m: MensagemRecebida,
  agora: Date = new Date(),
): Promise<ResultadoEntrada> {
  return comEspaco({ workspaceId, userId: null }, async (trx) => {
    if (m.deMim) return registrarSaidaDoAparelho(trx, workspaceId, m, agora);

    const conversa = await acharOuCriarConversa(trx, workspaceId, m);
    const inserida = await trx
      .insertInto("mensagens")
      .values({
        workspace_id: workspaceId,
        conversa_id: conversa.id,
        direcao: "entrada",
        autor: "contato",
        tipo: m.tipo,
        texto: m.texto,
        id_externo: m.idExterno,
        status: "recebida",
      })
      .onConflict((oc) => oc.columns(["workspace_id", "id_externo"]).where("id_externo", "is not", null).doNothing())
      .returning("id")
      .executeTakeFirst();
    // Reentrega do mesmo aviso: já gravado, nada mais acontece (nem segunda resposta do SDR).
    if (!inserida) return { gravada: false, conversaId: conversa.id, motivo: "duplicada" };

    // Pedido de saída ou recusa explícita ("não tenho interesse", "quem te deu meu número"): SDR e follow-up param
    // na hora, sem gastar IA (docs/sdr.md, "Inteligência de vendas"). Dúvida e preço nunca são recusa.
    const recusa = m.tipo === "texto" ? recusaExplicita(m.texto) : null;
    const pediu = pediuParaSair(m.texto) || recusa !== null;
    const saiuAgora = !conversa.saiu && pediu;
    // Quem tinha pedido para sair e escreve de novo (sem ser outro pedido de saída) retoma a conversa.
    const retomou = conversa.saiu && !pediu;
    await trx
      .updateTable("conversas")
      .set((eb) => ({
        nao_lidas: eb("nao_lidas", "+", 1),
        ultima_mensagem_em: agora,
        ultima_entrada_em: agora,
        ultima_previa: previa(m),
        ...(saiuAgora ? { saiu_em: agora } : {}),
        ...(retomou ? { saiu_em: null } : {}),
      }))
      .where("workspace_id", "=", workspaceId)
      .where("id", "=", conversa.id)
      .execute();

    // O contato respondeu: o follow-up para (e recomeça quando a nossa próxima mensagem sair).
    await pararFollowUp(trx, workspaceId, conversa.id, saiuAgora ? "pediu_sair" : "respondeu");
    // Automações e webhooks de "mensagem recebida" (docs/automacoes.md).
    await emitirEvento(trx, workspaceId, {
      tipo: "mensagem.recebida",
      contatoId: conversa.contatoId,
      dados: { texto: m.texto, tipo: m.tipo, conversaId: conversa.id, mensagemId: inserida.id },
    });
    if (conversa.saiu && !retomou) return { gravada: true, conversaId: conversa.id, motivo: "saiu" };
    if (saiuAgora) {
      await registrarEvento(trx, workspaceId, null, {
        tipo: "pediu_sair",
        texto:
          recusa === "sem_interesse"
            ? "Disse que não tem interesse: o SDR e o follow-up pararam"
            : recusa === "nao_reconhece_o_contato"
              ? "Disse que não reconhece o contato: o SDR e o follow-up pararam"
              : "Pediu para não receber mais mensagens automáticas",
        contatoId: conversa.contatoId,
      });
      return { gravada: true, conversaId: conversa.id, motivo: "pediu_sair" };
    }
    if ((!conversa.saiu || retomou) && !conversa.humano && !conversa.pausado) {
      await enfileirar(
        {
          tipo: TIPO_SDR,
          workspaceId,
          dados: { mensagemId: inserida.id },
          executarEm: new Date(agora.getTime() + ESPERA_SDR_MS),
          chaveUnica: `sdr:${inserida.id}`,
          maxTentativas: 3,
        },
        trx,
      );
    }
    return { gravada: true, conversaId: conversa.id };
  });
}
