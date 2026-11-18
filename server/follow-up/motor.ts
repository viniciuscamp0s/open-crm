import "server-only";
import { depoisDoToque, motivoParaParar, textoDoToque } from "@/lib/follow-up/cadencia";
import { dentroDaJanela, proximoHorarioPermitido } from "@/lib/follow-up/janela";
import { aplicarVariaveis } from "@/lib/follow-up/textos";
import { comEspaco } from "@/server/db/contexto";
import { enfileirar } from "@/server/fila/fila";
import { despachar, prepararSaida } from "@/server/whatsapp/envio";
import { chaveDoToque, foraDoTeste, fuso, lerConfigFollowUp, pararFollowUp, TIPO_TOQUE } from "./estado";

// Um toque do follow-up (docs/follow-up.md). Tarefa da fila com { conversaId, geracao }: se a geração
// mudou (o contato respondeu, alguém reiniciou), a tarefa é velha e não faz nada. Mensagem pronta, sem IA.
// Ordem segura contra queda: na mesma transação grava a mensagem "pendente", avança o estado e agenda o
// próximo toque; só depois envia. Uma repetição da tarefa encontra a geração ou o passo já avançados.

export type DesfechoToque = "enviado" | "velho" | "parado" | "reagendado" | "falha_no_envio";

export async function executarToque(
  workspaceId: string,
  dados: { conversaId?: unknown; geracao?: unknown },
  relogio: () => Date = () => new Date(),
): Promise<DesfechoToque> {
  const conversaId = typeof dados.conversaId === "string" ? dados.conversaId : null;
  const geracao = typeof dados.geracao === "number" ? dados.geracao : null;
  if (!conversaId || geracao === null) return "velho";
  const agora = relogio();

  const passo = await comEspaco({ workspaceId, userId: null }, async (trx) => {
    const estado = await trx
      .selectFrom("follow_ups")
      .selectAll()
      .where("workspace_id", "=", workspaceId)
      .where("conversa_id", "=", conversaId)
      .forUpdate()
      .executeTakeFirst();
    if (!estado || estado.fase === "parado" || estado.geracao !== geracao) return { desfecho: "velho" as const };
    if (estado.proximo_em && new Date(estado.proximo_em).getTime() > agora.getTime() + 1000) {
      return { desfecho: "velho" as const }; // tarefa adiantada de um agendamento que já mudou
    }

    const config = await lerConfigFollowUp(trx, workspaceId);
    const conversa = await trx
      .selectFrom("conversas as v")
      .innerJoin("contatos as c", (j) => j.onRef("c.id", "=", "v.contato_id").onRef("c.workspace_id", "=", "v.workspace_id"))
      .select(["v.humano_desde", "v.saiu_em", "v.contato_id", "c.nome", "c.telefone"])
      .where("v.workspace_id", "=", workspaceId)
      .where("v.id", "=", conversaId)
      .executeTakeFirstOrThrow();
    const negocios = await trx
      .selectFrom("negocios")
      .select("status")
      .where("workspace_id", "=", workspaceId)
      .where("contato_id", "=", conversa.contato_id)
      .execute();
    const motivo = motivoParaParar({
      ligado: config.ligado,
      saiu: !!conversa.saiu_em,
      humano: !!conversa.humano_desde,
      negocioFechado: negocios.length > 0 && negocios.every((n) => n.status !== "aberto"),
      foraDoTeste: foraDoTeste(config, conversa.telefone),
    });
    if (motivo) {
      await pararFollowUp(trx, workspaceId, conversaId, motivo);
      return { desfecho: "parado" as const };
    }

    const atual = { fase: estado.fase, passo: estado.passo, nutricaoIndice: estado.nutricao_indice };
    if (!dentroDaJanela(agora, fuso())) {
      // Fora do horário permitido (o relógio da fila atrasou, ou a config mudou): espera a próxima janela.
      const quando = proximoHorarioPermitido(agora, fuso());
      await trx
        .updateTable("follow_ups")
        .set({ proximo_em: quando })
        .where("workspace_id", "=", workspaceId)
        .where("conversa_id", "=", conversaId)
        .execute();
      await enfileirar(
        {
          tipo: TIPO_TOQUE,
          workspaceId,
          dados: { conversaId, geracao },
          executarEm: quando,
          chaveUnica: chaveDoToque(conversaId, geracao, `${atual.fase}-${atual.passo}-${atual.nutricaoIndice}-${quando.getTime()}`),
        },
        trx,
      );
      return { desfecho: "reagendado" as const };
    }

    const modelo = textoDoToque(atual, config);
    if (!modelo) {
      await pararFollowUp(trx, workspaceId, conversaId, "fim");
      return { desfecho: "parado" as const };
    }
    const mensagemId = await prepararSaida(
      trx,
      workspaceId,
      conversaId,
      aplicarVariaveis(modelo, { nome: conversa.nome }),
      atual.fase === "nutricao" ? "nutricao" : "follow_up",
      agora,
    );
    const proximo = depoisDoToque(atual, config, agora, fuso());
    await trx
      .updateTable("follow_ups")
      .set({
        fase: proximo.fase,
        passo: proximo.passo,
        nutricao_indice: proximo.nutricaoIndice,
        proximo_em: proximo.proximoEm,
        motivo_parada: proximo.motivo,
      })
      .where("workspace_id", "=", workspaceId)
      .where("conversa_id", "=", conversaId)
      .execute();
    if (proximo.proximoEm) {
      await enfileirar(
        {
          tipo: TIPO_TOQUE,
          workspaceId,
          dados: { conversaId, geracao },
          executarEm: proximo.proximoEm,
          chaveUnica: chaveDoToque(conversaId, geracao, `${proximo.fase}-${proximo.passo}-${proximo.nutricaoIndice}`),
        },
        trx,
      );
    }
    return { desfecho: "enviar" as const, mensagemId };
  });

  if (passo.desfecho !== "enviar") return passo.desfecho;
  const envio = await despachar(workspaceId, passo.mensagemId);
  return envio.ok ? "enviado" : "falha_no_envio";
}
