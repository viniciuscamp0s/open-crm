import "server-only";
import { z } from "zod";
import { deCampoDataHora } from "@/lib/agenda";
import { formatarReais } from "@/lib/dinheiro";
import { pendencia } from "@/lib/sdr/perguntas";
import { dadoDeTerceiro, type Turno } from "@/lib/sdr/prompt";
import { normalizarBusca, normalizarEmail } from "@/lib/texto";
import { registrarEvento } from "@/server/crm/linha-do-tempo";
import { comEspaco } from "@/server/db/contexto";
import { fuso, pararFollowUp } from "@/server/follow-up/estado";
import type { Ferramenta } from "./ia";

// Ferramentas que o SDR usa no CRM, presas ao espaço e ao contato da conversa: ele não enxerga nem mexe
// em outro contato. Toda entrada passa por Zod (a IA também é borda). Cada uma devolve um texto curto
// que volta para a IA.

export type EstadoDaRodada = {
  passouParaHumano: boolean;
  /** As perguntas da empresa e a conversa, para saber o que ainda falta perguntar. */
  perguntas: readonly string[];
  turnos: readonly Turno[];
  /** Encaminhamento de qualificado barrado nesta rodada: o motor envia este texto. */
  barrado: string | null;
};

export const SEM_DADO = "Não informou nenhum dado na conversa, não está qualificado.";

const ESQUEMAS = {
  salvar_contato: z.object({
    nome: z.string().trim().min(1).max(200).optional(),
    email: z.string().trim().max(254).optional(),
  }),
  criar_tarefa: z.object({
    titulo: z.string().trim().min(1).max(200),
    descricao: z.string().trim().max(2000).optional(),
    prazo: z.string().trim().max(20).optional(),
  }),
  passar_para_humano: z.object({
    motivo: z.string().trim().min(1).max(500),
    qualificado: z.boolean().default(false),
    prazo: z.string().trim().max(200).optional(),
    respondidas: z.array(z.coerce.number().int()).max(20).default([]),
  }),
};

export function ferramentasDoSdr(
  workspaceId: string,
  contatoId: string,
  conversaId: string,
  estado: EstadoDaRodada,
  agora: () => Date = () => new Date(),
): Ferramenta[] {
  const ctx = { workspaceId, userId: null };
  return [
    {
      nome: "salvar_contato",
      descricao: "Registra no CRM o nome e/ou o e-mail que o contato informou na conversa.",
      parametros: {
        type: "object",
        properties: {
          nome: { type: "string", description: "Nome completo como o contato disse" },
          email: { type: "string", description: "E-mail do contato" },
        },
        additionalProperties: false,
      },
      async executar(entrada) {
        const v = ESQUEMAS.salvar_contato.safeParse(entrada);
        if (!v.success) return "entrada inválida";
        const email = v.data.email === undefined ? undefined : normalizarEmail(v.data.email);
        if (email === undefined && v.data.email !== undefined) return "e-mail inválido; peça para o contato conferir";
        const mudancas = {
          ...(v.data.nome ? { nome: v.data.nome, nome_busca: normalizarBusca(v.data.nome) } : {}),
          ...(email ? { email } : {}),
        };
        if (!Object.keys(mudancas).length) return "nada para salvar";
        await comEspaco(ctx, (trx) =>
          trx
            .updateTable("contatos")
            .set(mudancas)
            .where("workspace_id", "=", workspaceId)
            .where("id", "=", contatoId)
            .execute(),
        );
        return "salvo";
      },
    },
    {
      nome: "criar_tarefa",
      descricao:
        "Cria uma tarefa para a equipe sobre este contato (retorno, visita, ligação, envio de proposta). Prazo opcional no formato AAAA-MM-DDTHH:MM, no horário local.",
      parametros: {
        type: "object",
        properties: {
          titulo: { type: "string", description: "O que a equipe precisa fazer, em uma frase" },
          descricao: { type: "string", description: "Detalhes combinados com o contato" },
          prazo: { type: "string", description: "AAAA-MM-DDTHH:MM" },
        },
        required: ["titulo"],
        additionalProperties: false,
      },
      async executar(entrada) {
        const v = ESQUEMAS.criar_tarefa.safeParse(entrada);
        if (!v.success) return "entrada inválida";
        const venceEm = v.data.prazo ? deCampoDataHora(v.data.prazo, fuso()) : null;
        await comEspaco(ctx, async (trx) => {
          await trx
            .insertInto("tarefas")
            .values({
              workspace_id: workspaceId,
              titulo: v.data.titulo,
              descricao: v.data.descricao ?? null,
              vence_em: venceEm,
              contato_id: contatoId,
            })
            .execute();
          await registrarEvento(trx, workspaceId, null, {
            tipo: "tarefa_criada",
            texto: `${v.data.titulo} (criada pelo SDR)`,
            contatoId,
          });
        });
        return venceEm ? "tarefa criada com prazo" : "tarefa criada";
      },
    },
    {
      nome: "consultar_negocios",
      descricao: "Mostra os negócios deste contato no CRM (título, etapa, valor e situação).",
      parametros: { type: "object", properties: {}, additionalProperties: false },
      async executar() {
        const negocios = await comEspaco(ctx, (trx) =>
          trx
            .selectFrom("negocios as n")
            .innerJoin("etapas as e", (j) => j.onRef("e.id", "=", "n.etapa_id").onRef("e.workspace_id", "=", "n.workspace_id"))
            .select(["n.titulo", "n.status", "n.valor_centavos", "e.nome as etapa"])
            .where("n.workspace_id", "=", workspaceId)
            .where("n.contato_id", "=", contatoId)
            .orderBy("n.criado_em", "desc")
            .limit(10)
            .execute(),
        );
        if (!negocios.length) return "nenhum negócio cadastrado para este contato";
        return negocios
          .map((n) => `${n.titulo}: etapa ${n.etapa}, ${n.status}, ${formatarReais(n.valor_centavos)}`)
          .join("\n");
      },
    },
    {
      nome: "passar_para_humano",
      descricao:
        "Passa a conversa para uma pessoa da equipe e para de responder sozinho. Use quando pedirem uma pessoa, houver reclamação, ou faltar informação na base.",
      parametros: {
        type: "object",
        properties: {
          motivo: { type: "string", description: "Por que precisa de uma pessoa, em uma frase" },
          qualificado: {
            type: "boolean",
            description:
              "true quando o contato está pronto para seguir para proposta, orçamento, visita ou compra. false para pedido de pessoa, suporte, reclamação, desconto, indicação ou assunto fora da base",
          },
          prazo: { type: "string", description: "Quando o contato disse que pretende começar. Vazio se não disse" },
          respondidas: {
            type: "array",
            items: { type: "integer" },
            description: "Números das perguntas antes de encaminhar que o contato já respondeu na conversa (o cadastro não conta)",
          },
        },
        required: ["motivo", "qualificado"],
        additionalProperties: false,
      },
      async executar(entrada) {
        const v = ESQUEMAS.passar_para_humano.safeParse(entrada);
        if (!v.success) return "entrada inválida";
        const { qualificado, prazo, respondidas } = v.data;
        const falta = qualificado
          ? pendencia({ perguntas: estado.perguntas, turnos: estado.turnos, respondidas, prazo })
          : null;
        estado.barrado = falta?.tipo === "pergunta" ? falta.texto : null;
        if (estado.barrado) return `ainda não passei: antes falta perguntar. Responda apenas: ${estado.barrado}`;
        const comPrazo = prazo ? `${v.data.motivo} Prazo: ${dadoDeTerceiro(prazo, 200)}` : v.data.motivo;
        const motivo = falta?.tipo === "sem_dado" ? `${SEM_DADO} ${comPrazo}` : comPrazo;
        await passarParaHumano(workspaceId, contatoId, conversaId, motivo, agora());
        estado.passouParaHumano = true;
        return "conversa passada para a equipe; despeça-se avisando que alguém vai continuar o atendimento";
      },
    },
  ];
}

/** Atendimento humano: o SDR e o follow-up param, e a equipe recebe uma tarefa com o motivo. */
export async function passarParaHumano(
  workspaceId: string,
  contatoId: string,
  conversaId: string,
  motivo: string,
  agora: Date,
): Promise<void> {
  await comEspaco({ workspaceId, userId: null }, async (trx) => {
    const r = await trx
      .updateTable("conversas")
      .set({ humano_desde: agora })
      .where("workspace_id", "=", workspaceId)
      .where("id", "=", conversaId)
      .where("humano_desde", "is", null)
      .executeTakeFirst();
    if (Number(r.numUpdatedRows) === 0) return; // já estava com uma pessoa
    await pararFollowUp(trx, workspaceId, conversaId, "humano");
    await trx
      .insertInto("tarefas")
      .values({
        workspace_id: workspaceId,
        titulo: "Continuar atendimento no WhatsApp",
        descricao: motivo,
        vence_em: agora,
        contato_id: contatoId,
      })
      .execute();
    await registrarEvento(trx, workspaceId, null, {
      tipo: "passou_para_humano",
      texto: `SDR passou a conversa para a equipe: ${motivo}`,
      contatoId,
    });
  });
}
