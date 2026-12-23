import "server-only";
import { sql } from "kysely";
import { ok, type Resultado } from "@/lib/resultado";
import { type Ctx, rodar } from "@/server/crm/base";

/**
 * Resumo curto do espaço: muda quando entra ou sai mensagem, alguém lê, assume ou pausa uma conversa, e quando
 * negócio ou contato nasce, muda ou some. A tela pergunta isto de tempos em tempos e só recarrega se mudou.
 */
export function versaoDoEspaco(ctx: Ctx): Promise<Resultado<string>> {
  return rodar(ctx, "trabalhar", "espaco.versao", async (trx) => {
    const ws = ctx.workspaceId;
    const { rows } = await sql<{ versao: string }>`
      select md5(concat_ws('|',
        (select concat_ws(',', count(*), max(ultima_mensagem_em), sum(nao_lidas), count(humano_desde),
                count(*) filter (where sdr_pausado), count(saiu_em)) from conversas where workspace_id = ${ws}),
        (select concat_ws(',', count(*), max(atualizado_em)) from negocios where workspace_id = ${ws}),
        (select concat_ws(',', count(*), max(atualizado_em)) from contatos where workspace_id = ${ws})
      )) as versao`.execute(trx);
    return ok(rows[0]?.versao ?? "");
  });
}
