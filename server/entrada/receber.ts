import "server-only";
import { lerLead } from "@/lib/entrada";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { normalizarBusca } from "@/lib/texto";
import { codigoDoErroDoBanco } from "@/server/crm/base";
import { obrigatoriosDaEtapa } from "@/server/crm/campos";
import { registrarEvento } from "@/server/crm/linha-do-tempo";
import { fimDaColuna } from "@/server/crm/negocios";
import { comEspaco, sistema } from "@/server/db/contexto";
import { log } from "@/server/log";

// Lead que chega pelo link de entrada (docs/api.md). Numa transação: acha o contato pelo telefone ou pelo
// e-mail (ou cria), registra "lead recebido" na linha do tempo com a mensagem e as UTMs e, se o link tem
// etapa, cria o negócio nela (a não ser que o contato já tenha negócio aberto naquele funil, ou que a
// etapa exija campo obrigatório). Dispara contato.criado, lead.recebido e negocio.criado.

export type LeadGravado = {
  contatoId: string | null;
  negocioId: string | null;
  novo: boolean;
  urlObrigado: string | null;
  ignorado?: boolean;
};

/**
 * O link existe e está ativo? Consulta pelo índice único do token, antes do limitador: token inventado nunca vira
 * contador na memória. A resposta fica 30 s em cache (só para tokens que existem), para o limite não custar uma
 * consulta por requisição no tráfego normal.
 */
const linksConhecidos = new Map<string, number>();
export async function linkAtivoExiste(token: string, agora: number = Date.now()): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return false;
  const ate = linksConhecidos.get(token);
  if (ate && ate > agora) return true;
  const link = await sistema()
    .selectFrom("links_entrada")
    .select("id")
    .where("token", "=", token)
    .where("ativo", "=", true)
    .executeTakeFirst();
  if (!link) {
    linksConhecidos.delete(token);
    return false;
  }
  if (linksConhecidos.size >= 5_000) linksConhecidos.clear();
  linksConhecidos.set(token, agora + 30_000);
  return true;
}

export async function receberLead(token: string, corpo: Record<string, unknown>, requestId?: string | null): Promise<Resultado<LeadGravado>> {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return falha("nao_encontrado");
  const link = await sistema()
    .selectFrom("links_entrada")
    .selectAll()
    .where("token", "=", token)
    .where("ativo", "=", true)
    .executeTakeFirst();
  if (!link) return falha("nao_encontrado");
  const lido = lerLead(corpo);
  if (!lido.ok) {
    // Robô que preencheu o campo escondido: responde como se tivesse dado certo e não grava nada.
    if (lido.motivo === "armadilha")
      return ok({ contatoId: null, negocioId: null, novo: false, urlObrigado: link.url_obrigado, ignorado: true });
    return falha(lido.motivo === "telefone_invalido" ? "telefone_invalido" : "lead_sem_contato");
  }
  const lead = lido.lead;
  const ws = link.workspace_id;
  try {
    return await comEspaco({ workspaceId: ws, userId: null }, async (trx) => {
      let contato = lead.telefone
        ? await trx.selectFrom("contatos").select("id").where("workspace_id", "=", ws).where("telefone", "=", lead.telefone).executeTakeFirst()
        : undefined;
      if (!contato && lead.email) {
        contato = await trx
          .selectFrom("contatos")
          .select("id")
          .where("workspace_id", "=", ws)
          .where("email", "=", lead.email)
          .orderBy("criado_em")
          .limit(1)
          .executeTakeFirst();
      }
      const novo = !contato;
      if (!contato) {
        contato = await trx
          .insertInto("contatos")
          .values({
            workspace_id: ws,
            nome: lead.nome,
            nome_busca: normalizarBusca(lead.nome),
            telefone: lead.telefone,
            email: lead.email,
            origem: lead.origem ?? link.origem ?? "link de entrada",
          })
          .returning("id")
          .executeTakeFirstOrThrow();
        await registrarEvento(trx, ws, null, { tipo: "contato_criado", contatoId: contato.id, dados: { link: link.nome } });
      }
      await registrarEvento(trx, ws, null, {
        tipo: "lead_recebido",
        contatoId: contato.id,
        texto: link.nome,
        dados: { link_id: link.id, mensagem: lead.mensagem, empresa: lead.empresa, origem: lead.origem, utm: lead.utm },
      });

      let negocioId: string | null = null;
      if (link.funil_id && link.etapa_id) {
        const aberto = await trx
          .selectFrom("negocios")
          .select("id")
          .where("workspace_id", "=", ws)
          .where("contato_id", "=", contato.id)
          .where("funil_id", "=", link.funil_id)
          .where("status", "=", "aberto")
          .executeTakeFirst();
        const obrigatorios = await obrigatoriosDaEtapa(trx, ws, link.etapa_id);
        if (!aberto && obrigatorios.length === 0) {
          const n = await trx
            .insertInto("negocios")
            .values({
              workspace_id: ws,
              titulo: lead.nome.slice(0, 200),
              funil_id: link.funil_id,
              etapa_id: link.etapa_id,
              contato_id: contato.id,
              posicao: await fimDaColuna(trx, ws, link.etapa_id),
            })
            .returning("id")
            .executeTakeFirstOrThrow();
          negocioId = n.id;
          await registrarEvento(trx, ws, null, { tipo: "negocio_criado", negocioId, contatoId: contato.id, texto: lead.nome });
        }
      }
      await trx
        .updateTable("links_entrada")
        .set((eb) => ({ recebidos: eb("recebidos", "+", 1), ultimo_em: new Date() }))
        .where("workspace_id", "=", ws)
        .where("id", "=", link.id)
        .execute();
      return ok({ contatoId: contato.id, negocioId, novo, urlObrigado: link.url_obrigado });
    });
  } catch (erro) {
    const codigo = codigoDoErroDoBanco(erro);
    if (codigo === "falha_interna") log.erro("entrada", "lead_falhou", erro, { workspaceId: ws, requestId });
    return falha(codigo);
  }
}
