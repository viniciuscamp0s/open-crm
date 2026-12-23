import "server-only";
import { type RawBuilder, sql } from "kysely";
import { numerosDaBusca } from "@/lib/telefone";
import { escaparLike, normalizarBusca, padraoDeNome } from "@/lib/texto";

// A busca da caixa de entrada e do Kanban é uma só: nome, telefone, e-mail, empresa, título do negócio e
// texto das mensagens, na base inteira. As funções moram na migração 0009 e filtram o espaço da transação.

function padroes(termo: string) {
  const telefones = numerosDaBusca(termo).map((n) => `%${n}%`);
  return sql`${padraoDeNome(termo)}::text, ${`%${escaparLike(normalizarBusca(termo))}%`}::text, ${telefones}::text[]`;
}

/** "o contato desta coluna casa com o termo", com os títulos dos negócios dele. */
export function contatoCasa(coluna: string, termo: string): RawBuilder<boolean> {
  return sql<boolean>`${sql.ref(coluna)} in (select open_crm_buscar_contatos(${padroes(termo)}, true))`;
}

export function negocioCasa(coluna: string, termo: string): RawBuilder<boolean> {
  return sql<boolean>`${sql.ref(coluna)} in (select open_crm_buscar_negocios(${padroes(termo)}))`;
}
