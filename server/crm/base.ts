import "server-only";
import type { z } from "zod";
import type { CodigoErro } from "@/lib/erros";
import { type Acao, type PapelNoEspaco, pode } from "@/lib/papeis";
import { falha, type Resultado } from "@/lib/resultado";
import { comEspaco, type Trx } from "@/server/db/contexto";
import { log } from "@/server/log";

// Moldura de toda função de CRM: confere o papel, abre comEspaco, desfaz a transação quando o resultado é
// falha e converte erro inesperado em código estável (o detalhe vai só para o log).

// userId nulo: quem age é a automação, a API ou o link de entrada (sem pessoa por trás).
export type Ctx = { workspaceId: string; userId: string | null; papel: PapelNoEspaco; requestId?: string };

class FalhaControlada extends Error {
  constructor(readonly resultado: Resultado<never>) {
    super("falha_controlada");
  }
}

export async function rodar<T>(
  ctx: Ctx,
  acao: Acao,
  escopo: string,
  fn: (trx: Trx) => Promise<Resultado<T>>,
): Promise<Resultado<T>> {
  if (!pode(ctx.papel, acao)) return falha("sem_permissao");
  try {
    return await comEspaco(ctx, async (trx) => {
      const resultado = await fn(trx);
      if (!resultado.ok) throw new FalhaControlada(resultado as Resultado<never>);
      return resultado;
    });
  } catch (erro) {
    if (erro instanceof FalhaControlada) return erro.resultado;
    const codigo = codigoDoErroDoBanco(erro);
    if (codigo === "falha_interna") {
      log.erro(escopo, "falha_inesperada", erro, { workspaceId: ctx.workspaceId, requestId: ctx.requestId });
    } else {
      log.aviso(escopo, codigo, {
        workspaceId: ctx.workspaceId,
        requestId: ctx.requestId,
        pg: (erro as { code?: string }).code,
      });
    }
    return falha(codigo);
  }
}

/** Erros do Postgres que são esperados (corrida, dado que sumiu) viram código; o resto é falha_interna. */
export function codigoDoErroDoBanco(erro: unknown): CodigoErro {
  const e = erro as { code?: string; constraint?: string; message?: string };
  if (e?.code === "23505") {
    if (e.constraint === "meta_paginas_page_id_key" || /meta_paginas_page_id_key/.test(e.message ?? ""))
      return "meta_pagina_em_uso";
    return e.constraint === "contatos_telefone_unico" || /contatos_telefone_unico/.test(e.message ?? "")
      ? "telefone_em_uso"
      : "conflito";
  }
  if (e?.code === "23503") return "nao_encontrado";
  if (e?.code === "23514" || e?.code === "22P02" || e?.code === "22001") return "dados_invalidos";
  if (e?.code === "42501") return "sem_permissao";
  return "falha_interna";
}

/** Zod na borda: entrada desconhecida vira tipo de domínio, ou falha com os campos inválidos. */
export function analisar<S extends z.ZodType>(
  esquema: S,
  entrada: unknown,
): { ok: true; data: z.infer<S> } | { ok: false; resultado: Resultado<never> } {
  const r = esquema.safeParse(entrada);
  if (r.success) return { ok: true, data: r.data };
  const campos = [...new Set(r.error.issues.map((i) => String(i.path[0] ?? "")).filter(Boolean))];
  const codigo = r.error.issues.some((i) => i.message === "telefone_invalido")
    ? "telefone_invalido"
    : "dados_invalidos";
  return { ok: false, resultado: falha(codigo, campos) };
}
