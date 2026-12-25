import "server-only";
import { proximoHorarioPermitido } from "@/lib/follow-up/janela";
import { temDado } from "@/lib/sdr/perguntas";
import { ESPERA_DO_PRAZO_MS, JANELA_DO_PRAZO, VALIDADE_DO_PRAZO_MS } from "@/lib/sdr/prazo";
import { historicoParaIA, LIMITE_HISTORICO } from "@/lib/sdr/prompt";
import { comEspaco, type Trx } from "@/server/db/contexto";
import { enfileirar } from "@/server/fila/fila";
import { fuso } from "@/server/follow-up/estado";
import { passarParaHumano } from "./ferramentas";

// Saída por silêncio (docs/sdr.md): quem parou numa pergunta antes de encaminhar vai para a equipe mesmo assim,
// desde que já tenha dito algum dado (sem perguntas da empresa, vale só a do prazo, sem exigir dado).
// Nenhuma mensagem sai para o contato. Tarefa da fila, segura para repetir.

export const TIPO_PRAZO = "sdr.prazo";

export type DesfechoPrazo = "encaminhado" | "velho" | "reagendado";

/** Na mesma transação que grava a pergunta: a tarefa só existe se a pergunta existir. */
export async function agendarSilencioDoPrazo(
  trx: Trx,
  workspaceId: string,
  conversaId: string,
  saidaId: string,
  agora: Date,
): Promise<void> {
  await enfileirar(
    {
      tipo: TIPO_PRAZO,
      workspaceId,
      dados: { conversaId, saidaId, perguntadoEm: agora.getTime() },
      executarEm: new Date(agora.getTime() + ESPERA_DO_PRAZO_MS),
      chaveUnica: `prazo:${saidaId}`,
    },
    trx,
  );
}

export async function executarSilencioDoPrazo(
  workspaceId: string,
  dados: { conversaId?: unknown; saidaId?: unknown; perguntadoEm?: unknown },
  relogio: () => Date = () => new Date(),
): Promise<DesfechoPrazo> {
  const { conversaId, saidaId, perguntadoEm } = dados;
  if (typeof conversaId !== "string" || typeof saidaId !== "string" || typeof perguntadoEm !== "number") return "velho";
  const agora = relogio();

  const passo = await comEspaco({ workspaceId, userId: null }, async (trx) => {
    const config = await trx.selectFrom("sdr_config").select(["ligado", "perguntas"]).where("workspace_id", "=", workspaceId).executeTakeFirst();
    const conversa = await trx
      .selectFrom("conversas")
      .select(["contato_id", "humano_desde", "saiu_em", "sdr_pausado"])
      .where("workspace_id", "=", workspaceId)
      .where("id", "=", conversaId)
      .executeTakeFirst();
    const pergunta = await trx
      .selectFrom("mensagens")
      .select(["criado_em", "status"])
      .where("workspace_id", "=", workspaceId)
      .where("conversa_id", "=", conversaId)
      .where("id", "=", saidaId)
      .executeTakeFirst();
    if (!config?.ligado || !conversa || conversa.humano_desde || conversa.saiu_em || conversa.sdr_pausado) return "velho";
    if (!pergunta || pergunta.status === "falhou") return "velho";
    if (agora.getTime() - perguntadoEm > VALIDADE_DO_PRAZO_MS) return "velho";
    // O contato respondeu, ou alguém da equipe já escreveu: o silêncio acabou.
    const depois = await trx
      .selectFrom("mensagens")
      .select("id")
      .where("workspace_id", "=", workspaceId)
      .where("conversa_id", "=", conversaId)
      .where("criado_em", ">", pergunta.criado_em)
      .where((eb) => eb.or([eb("direcao", "=", "entrada"), eb("autor", "=", "humano")]))
      .limit(1)
      .executeTakeFirst();
    if (depois) return "velho";
    // Quem não disse nada não vai à equipe como qualificado: fica com o follow-up.
    if (config.perguntas.length) {
      const historico = await trx
        .selectFrom("mensagens")
        .select(["autor", "tipo", "texto"])
        .where("workspace_id", "=", workspaceId)
        .where("conversa_id", "=", conversaId)
        .where("status", "!=", "falhou")
        .orderBy("criado_em", "desc")
        .limit(LIMITE_HISTORICO)
        .execute();
      const turnos = historicoParaIA(historico.reverse());
      if (!temDado({ perguntas: config.perguntas, turnos, respondidas: [] })) return "velho";
    }

    const quando = proximoHorarioPermitido(agora, fuso(), JANELA_DO_PRAZO);
    if (quando.getTime() > agora.getTime()) {
      await enfileirar(
        {
          tipo: TIPO_PRAZO,
          workspaceId,
          dados: { conversaId, saidaId, perguntadoEm },
          executarEm: quando,
          chaveUnica: `prazo:${saidaId}:${quando.getTime()}`,
        },
        trx,
      );
      return "reagendado";
    }
    return { contatoId: conversa.contato_id };
  });

  if (typeof passo === "string") return passo;
  await passarParaHumano(workspaceId, passo.contatoId, conversaId, "Qualificado sem resposta à última pergunta há 2 horas", agora);
  return "encaminhado";
}
