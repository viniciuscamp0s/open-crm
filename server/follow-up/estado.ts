import "server-only";
import { type ConfigFollowUp, inicio } from "@/lib/follow-up/cadencia";
import { FUSO_PADRAO } from "@/lib/agenda";
import { NUTRICAO_PADRAO, PASSOS_PADRAO } from "@/lib/follow-up/textos";
import type { Trx } from "@/server/db/contexto";
import type { ModoTeste } from "@/server/db/tipos";
import { enfileirar } from "@/server/fila/fila";

// Liga e desliga o follow-up de uma conversa, sempre dentro da transação de quem provocou (mensagem
// nossa que saiu, resposta do contato, pedido de saída). A tarefa da fila nasce na mesma transação.

export const TIPO_TOQUE = "followup.toque";
export const fuso = () => process.env.OPEN_CRM_FUSO || FUSO_PADRAO;

export type ConfigCompleta = ConfigFollowUp & { ligado: boolean; modo: ModoTeste; numeroTeste: string | null };

/** Configuração do espaço; sem linha gravada, os padrões (desligado, em modo teste). */
export async function lerConfigFollowUp(trx: Trx, workspaceId: string): Promise<ConfigCompleta> {
  const c = await trx
    .selectFrom("follow_up_config")
    .selectAll()
    .where("workspace_id", "=", workspaceId)
    .executeTakeFirst();
  if (!c) {
    return {
      ligado: false,
      modo: "teste",
      numeroTeste: null,
      passos: PASSOS_PADRAO,
      nutricaoLigada: true,
      nutricao: NUTRICAO_PADRAO,
    };
  }
  return {
    ligado: c.ligado,
    modo: c.modo,
    numeroTeste: c.numero_teste,
    passos: c.passos,
    nutricaoLigada: c.nutricao_ligada,
    nutricao: c.nutricao,
  };
}

/** No modo teste, só a conversa do número de teste recebe follow-up. */
export function foraDoTeste(c: ConfigCompleta, telefone: string | null): boolean {
  return c.modo === "teste" && (!c.numeroTeste || c.numeroTeste !== telefone);
}

export function chaveDoToque(conversaId: string, geracao: number, rotulo: string): string {
  return `fu:${conversaId}:${geracao}:${rotulo}`;
}

/**
 * Recomeça a cadência depois de uma mensagem nossa (SDR ou pessoa). Não faz nada se o follow-up está
 * desligado, se a conversa está com atendimento humano, se o contato pediu para sair, ou no modo teste
 * para quem não é o número de teste.
 */
export async function reiniciarFollowUp(
  trx: Trx,
  workspaceId: string,
  conversaId: string,
  agora: Date,
): Promise<void> {
  const config = await lerConfigFollowUp(trx, workspaceId);
  if (!config.ligado) return;
  const conversa = await trx
    .selectFrom("conversas as v")
    .innerJoin("contatos as c", (j) => j.onRef("c.id", "=", "v.contato_id").onRef("c.workspace_id", "=", "v.workspace_id"))
    .select(["v.humano_desde", "v.saiu_em", "c.telefone"])
    .where("v.workspace_id", "=", workspaceId)
    .where("v.id", "=", conversaId)
    .executeTakeFirst();
  if (!conversa || conversa.humano_desde || conversa.saiu_em || foraDoTeste(config, conversa.telefone)) return;

  const atual = await trx
    .selectFrom("follow_ups")
    .select(["geracao", "nutricao_indice"])
    .where("workspace_id", "=", workspaceId)
    .where("conversa_id", "=", conversaId)
    .executeTakeFirst();
  const geracao = (atual?.geracao ?? 0) + 1;
  const proximo = inicio(config, agora, fuso(), atual?.nutricao_indice ?? 0);
  const valores = {
    fase: proximo.fase,
    passo: proximo.passo,
    geracao,
    nutricao_indice: proximo.nutricaoIndice,
    proximo_em: proximo.proximoEm,
    motivo_parada: proximo.motivo,
  };
  await trx
    .insertInto("follow_ups")
    .values({ workspace_id: workspaceId, conversa_id: conversaId, ...valores })
    .onConflict((oc) => oc.columns(["workspace_id", "conversa_id"]).doUpdateSet(valores))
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
}

/** Para o follow-up (o contato respondeu, pediu para sair, entrou humano). Tarefa já na fila vira inofensiva. */
export async function pararFollowUp(trx: Trx, workspaceId: string, conversaId: string, motivo: string): Promise<void> {
  await trx
    .updateTable("follow_ups")
    .set((eb) => ({
      fase: "parado",
      proximo_em: null,
      motivo_parada: motivo.slice(0, 40),
      geracao: eb("geracao", "+", 1),
    }))
    .where("workspace_id", "=", workspaceId)
    .where("conversa_id", "=", conversaId)
    .where("fase", "!=", "parado")
    .execute();
}
