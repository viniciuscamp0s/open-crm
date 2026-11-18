import "server-only";
import { diaLocal, FUSO_PADRAO } from "@/lib/agenda";
import type { AcaoAutomacao } from "@/lib/automacoes/regras";
import { dentroDaJanela, proximoHorarioPermitido } from "@/lib/follow-up/janela";
import type { Ctx } from "@/server/crm/base";
import { registrarEvento } from "@/server/crm/linha-do-tempo";
import { moverNegocio } from "@/server/crm/negocios";
import { salvarTarefa } from "@/server/crm/tarefas";
import { comEspaco, sistema } from "@/server/db/contexto";
import type { EventoGuardado, RetratoDoEvento } from "@/server/eventos/contexto";
import { enfileirar } from "@/server/fila/fila";
import { criarEntrega } from "@/server/webhooks/entrega";

// Cada ação de automação (docs/automacoes.md). Age como "automação": sem pessoa (userId nulo), com o poder
// de quem trabalha no CRM. Toda mudança passa pelas mesmas funções da tela (mesmas validações, mesmos
// campos obrigatórios), e o evento que ela gera leva a cadeia (trava contra laço).

export const TIPO_WHATSAPP_AUTOMACAO = "automacao.whatsapp";
export type ResultadoAcao = { ok: boolean; detalhe: string };

const fuso = () => process.env.OPEN_CRM_FUSO || FUSO_PADRAO;

export async function executarAcao(
  acao: AcaoAutomacao,
  p: {
    workspaceId: string;
    ev: EventoGuardado;
    retrato: RetratoDoEvento;
    execucaoId: string;
    indice: number;
    agora: Date;
  },
): Promise<ResultadoAcao> {
  const ctx: Ctx = { workspaceId: p.workspaceId, userId: null, papel: "admin" };
  const { negocio, contato } = p.retrato;
  switch (acao.tipo) {
    case "mover_etapa": {
      if (!negocio) return { ok: false, detalhe: "mover_etapa: o evento não tem negócio" };
      if (negocio.etapa_id === acao.etapaId) return { ok: true, detalhe: "mover_etapa: já estava na etapa" };
      const r = await moverNegocio(ctx, { id: negocio.id, etapaId: acao.etapaId });
      return r.ok ? { ok: true, detalhe: "mover_etapa: ok" } : { ok: false, detalhe: `mover_etapa: ${r.error.code}` };
    }
    case "criar_tarefa": {
      const vence = new Date(p.agora.getTime() + acao.prazoDias * 86_400_000);
      const responsavelId =
        acao.responsavel === "do_negocio"
          ? (negocio?.responsavel_id ?? null)
          : acao.responsavel === "ninguem"
            ? null
            : acao.responsavel;
      const r = await salvarTarefa(ctx, {
        titulo: acao.titulo,
        venceEm: `${diaLocal(vence, fuso())}T18:00`,
        responsavelId,
        contatoId: contato?.id ?? null,
        negocioId: negocio?.id ?? null,
      });
      return r.ok ? { ok: true, detalhe: "criar_tarefa: ok" } : { ok: false, detalhe: `criar_tarefa: ${r.error.code}` };
    }
    case "atribuir": {
      if (!negocio) return { ok: false, detalhe: "atribuir: o evento não tem negócio" };
      try {
        await comEspaco(ctx, async (trx) => {
          await trx
            .updateTable("negocios")
            .set({ responsavel_id: acao.userId })
            .where("workspace_id", "=", p.workspaceId)
            .where("id", "=", negocio.id)
            .execute();
        });
        return { ok: true, detalhe: "atribuir: ok" };
      } catch {
        // A chave estrangeira recusa quem não é membro do espaço.
        return { ok: false, detalhe: "atribuir: a pessoa não é membro deste espaço" };
      }
    }
    case "etiquetar": {
      if (!contato) return { ok: false, detalhe: "etiquetar: o evento não tem contato" };
      if (contato.etiquetas.includes(acao.etiqueta)) return { ok: true, detalhe: "etiquetar: já tinha a etiqueta" };
      await comEspaco(ctx, async (trx) => {
        const atual = await trx
          .selectFrom("contatos")
          .select("etiquetas")
          .where("workspace_id", "=", p.workspaceId)
          .where("id", "=", contato.id)
          .forUpdate()
          .executeTakeFirst();
        if (!atual || atual.etiquetas.includes(acao.etiqueta) || atual.etiquetas.length >= 30) return;
        await trx
          .updateTable("contatos")
          .set({ etiquetas: [...atual.etiquetas, acao.etiqueta] })
          .where("workspace_id", "=", p.workspaceId)
          .where("id", "=", contato.id)
          .execute();
        await registrarEvento(trx, p.workspaceId, null, {
          tipo: "etiqueta_adicionada",
          contatoId: contato.id,
          texto: acao.etiqueta,
          dados: { etiqueta: acao.etiqueta },
        });
      });
      return { ok: true, detalhe: "etiquetar: ok" };
    }
    case "enviar_whatsapp": {
      if (!contato) return { ok: false, detalhe: "enviar_whatsapp: o evento não tem contato" };
      // Nada automático sai fora da janela comercial nem no domingo: espera o próximo horário permitido.
      const agora = dentroDaJanela(p.agora, fuso());
      const quando = agora ? p.agora : proximoHorarioPermitido(p.agora, fuso());
      await enfileirar({
        tipo: TIPO_WHATSAPP_AUTOMACAO,
        workspaceId: p.workspaceId,
        dados: { contatoId: contato.id, texto: acao.texto },
        executarEm: quando,
        chaveUnica: `autowa:${p.execucaoId}:${p.indice}`,
        maxTentativas: 1,
      });
      return {
        ok: true,
        detalhe: agora ? "enviar_whatsapp: na fila" : `enviar_whatsapp: agendado para ${quando.toISOString()}`,
      };
    }
    case "chamar_webhook": {
      const w = await sistema()
        .selectFrom("webhooks_saida")
        .select(["id", "ativo"])
        .where("workspace_id", "=", p.workspaceId)
        .where("id", "=", acao.webhookId)
        .executeTakeFirst();
      if (!w) return { ok: false, detalhe: "chamar_webhook: o webhook não existe mais" };
      if (!w.ativo) return { ok: false, detalhe: "chamar_webhook: webhook desligado" };
      await criarEntrega(p.workspaceId, w.id, p.ev);
      return { ok: true, detalhe: "chamar_webhook: entrega criada" };
    }
  }
}
