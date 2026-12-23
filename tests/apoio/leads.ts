import type { Resultado } from "@/lib/resultado";
import type { Ctx } from "@/server/crm/base";
import { salvarContato } from "@/server/crm/contatos";
import { semearFunilPadrao } from "@/server/crm/funis";
import { salvarNegocio } from "@/server/crm/negocios";
import type { BancoDeTeste } from "./banco";
import { criarEspaco } from "./dados";

// Leads de mentira (contato, negócio e conversa) para os testes do Kanban e da caixa de entrada.

export function dado<T>(r: Resultado<T>): T {
  if (!r.ok) throw new Error(`esperava ok, veio ${r.error.code} ${r.error.campos?.join(",") ?? ""}`);
  return r.data;
}

export async function espacoComFunil(banco: BancoDeTeste, nome = "Loja"): Promise<Ctx & { userId: string }> {
  const e = await criarEspaco(banco.db, nome);
  await banco.db.transaction().execute((trx) => semearFunilPadrao(trx, e.workspaceId));
  return { workspaceId: e.workspaceId, userId: e.userId, papel: "dono" };
}

type Lead = {
  nome: string;
  telefone?: string;
  etiquetas?: string[];
  origem?: string;
  titulo?: string;
  valor?: string;
  etapaId?: string;
  responsavelId?: string;
  conversa?: {
    jid: string;
    mensagens?: [de: "contato" | "nos", texto: string][];
    naoLidas?: number;
    humano?: boolean;
  };
};

/** Cria o lead pelas funções do CRM; a conversa entra direto no banco (o webhook tem teste próprio). */
export async function criarLead(banco: BancoDeTeste, ctx: Ctx, l: Lead) {
  const contato = dado(
    await salvarContato(ctx, {
      nome: l.nome,
      telefone: l.telefone,
      etiquetas: l.etiquetas,
      origem: l.origem,
    }),
  );
  const negocio = dado(
    await salvarNegocio(ctx, {
      titulo: l.titulo ?? `Negócio ${l.nome}`,
      valor: l.valor,
      contatoId: contato.id,
      etapaId: l.etapaId,
      responsavelId: l.responsavelId,
    }),
  );
  let conversaId: string | null = null;
  if (l.conversa) {
    const mensagens = l.conversa.mensagens ?? [["contato", "Oi"]];
    const inicio = Date.UTC(2026, 0, 1);
    const hora = (i: number) => new Date(inicio + i * 60_000);
    const entrada = mensagens.map((m) => m[0]).lastIndexOf("contato");
    conversaId = (
      await banco.db
        .insertInto("conversas")
        .values({
          workspace_id: ctx.workspaceId,
          contato_id: contato.id,
          jid: l.conversa.jid,
          nao_lidas: l.conversa.naoLidas ?? 0,
          humano_desde: l.conversa.humano ? hora(0) : null,
          ultima_mensagem_em: hora(mensagens.length - 1),
          ultima_entrada_em: entrada >= 0 ? hora(entrada) : null,
          ultima_previa: mensagens.at(-1)?.[1] ?? null,
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    await banco.db
      .insertInto("mensagens")
      .values(
        mensagens.map(([de, texto], i) => ({
          workspace_id: ctx.workspaceId,
          conversa_id: conversaId ?? "",
          direcao: de === "contato" ? ("entrada" as const) : ("saida" as const),
          autor: de === "contato" ? ("contato" as const) : ("humano" as const),
          texto,
          status: de === "contato" ? ("recebida" as const) : ("enviada" as const),
          criado_em: hora(i),
        })),
      )
      .execute();
  }
  return { contatoId: contato.id, negocioId: negocio.id, conversaId: conversaId ?? "" };
}
