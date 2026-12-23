import "server-only";
import { z } from "zod";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { escaparLike, normalizarBusca } from "@/lib/texto";
import type { Empresa } from "@/server/db/tipos";
import { analisar, type Ctx, rodar } from "./base";
import { negociosLigados } from "./contatos";
import {
  busca,
  emailOpcional,
  POR_PAGINA,
  textoObrigatorio,
  textoOpcional,
  uuid,
  uuidOpcional,
} from "./esquemas";
import { type EventoComAutor, listarEventos, registrarEvento } from "./linha-do-tempo";

// Empresas-clientes (B2B). O telefone aqui é livre (central, ramal): não vira chave de nada.

const dadosEmpresa = z.object({
  id: uuidOpcional,
  nome: textoObrigatorio(200),
  site: textoOpcional(300),
  telefone: textoOpcional(40),
  email: emailOpcional,
  notas: textoOpcional(5000),
});

export function salvarEmpresa(ctx: Ctx, entrada: unknown): Promise<Resultado<{ id: string }>> {
  return rodar(ctx, "trabalhar", "empresas.salvar", async (trx) => {
    const v = analisar(dadosEmpresa, entrada);
    if (!v.ok) return v.resultado;
    const d = v.data;
    const valores = {
      nome: d.nome,
      nome_busca: normalizarBusca(d.nome),
      site: d.site,
      telefone: d.telefone,
      email: d.email,
      notas: d.notas,
    };
    if (d.id) {
      const r = await trx
        .updateTable("empresas")
        .set(valores)
        .where("workspace_id", "=", ctx.workspaceId)
        .where("id", "=", d.id)
        .executeTakeFirst();
      return Number(r.numUpdatedRows) === 1 ? ok({ id: d.id }) : falha("nao_encontrado");
    }
    const nova = await trx
      .insertInto("empresas")
      .values({ ...valores, workspace_id: ctx.workspaceId, criado_por: ctx.userId })
      .returning("id")
      .executeTakeFirstOrThrow();
    await registrarEvento(trx, ctx.workspaceId, ctx.userId, { tipo: "empresa_criada", empresaId: nova.id });
    return ok({ id: nova.id });
  });
}

export type EmpresaNaLista = Pick<Empresa, "id" | "nome" | "site" | "telefone" | "email"> & {
  contatos: number;
};

export function listarEmpresas(
  ctx: Ctx,
  entrada: unknown,
): Promise<Resultado<{ itens: EmpresaNaLista[]; temMais: boolean; pagina: number }>> {
  return rodar(ctx, "trabalhar", "empresas.listar", async (trx) => {
    const v = analisar(busca, entrada);
    if (!v.ok) return v.resultado;
    const { termo, pagina } = v.data;
    let q = trx
      .selectFrom("empresas as e")
      .select(["e.id", "e.nome", "e.site", "e.telefone", "e.email"])
      .select((eb) =>
        eb
          .selectFrom("contatos as c")
          .select(eb.fn.countAll<number>().as("n"))
          .whereRef("c.empresa_id", "=", "e.id")
          .whereRef("c.workspace_id", "=", "e.workspace_id")
          .as("contatos"),
      )
      .where("e.workspace_id", "=", ctx.workspaceId);
    const t = termo.trim();
    if (t) {
      q = q.where((eb) =>
        eb.or([
          eb("e.nome_busca", "like", `%${escaparLike(normalizarBusca(t))}%`),
          eb("e.email", "like", `%${escaparLike(t.toLowerCase())}%`),
          eb("e.telefone", "like", `%${escaparLike(t)}%`),
        ]),
      );
    }
    const linhas = await q
      .orderBy("e.nome_busca")
      .orderBy("e.id")
      .limit(POR_PAGINA + 1)
      .offset((pagina - 1) * POR_PAGINA)
      .execute();
    const itens = linhas.slice(0, POR_PAGINA).map((l) => ({ ...l, contatos: Number(l.contatos ?? 0) }));
    return ok({ itens, temMais: linhas.length > POR_PAGINA, pagina });
  });
}

export type DetalheEmpresa = {
  empresa: Empresa;
  contatos: { id: string; nome: string; telefone: string | null; email: string | null }[];
  negocios: Awaited<ReturnType<typeof negociosLigados>>;
  eventos: EventoComAutor[];
};

export function obterEmpresa(ctx: Ctx, id: unknown): Promise<Resultado<DetalheEmpresa>> {
  return rodar(ctx, "trabalhar", "empresas.obter", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const empresa = await trx
      .selectFrom("empresas")
      .selectAll()
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    if (!empresa) return falha("nao_encontrado");
    const contatos = await trx
      .selectFrom("contatos")
      .select(["id", "nome", "telefone", "email"])
      .where("workspace_id", "=", ctx.workspaceId)
      .where("empresa_id", "=", empresa.id)
      .orderBy("nome_busca")
      .limit(200)
      .execute();
    const negocios = await negociosLigados(trx, ctx.workspaceId, { empresaId: empresa.id });
    const eventos = await listarEventos(trx, ctx.workspaceId, { empresaId: empresa.id });
    return ok({ empresa, contatos, negocios, eventos });
  });
}

export function excluirEmpresa(ctx: Ctx, id: unknown): Promise<Resultado<null>> {
  return rodar(ctx, "trabalhar", "empresas.excluir", async (trx) => {
    const v = analisar(uuid, id);
    if (!v.ok) return falha("nao_encontrado");
    const r = await trx
      .deleteFrom("empresas")
      .where("workspace_id", "=", ctx.workspaceId)
      .where("id", "=", v.data)
      .executeTakeFirst();
    return Number(r.numDeletedRows) === 1 ? ok(null) : falha("nao_encontrado");
  });
}

/** `atual` entra sempre, mesmo além do limite: sem ela na lista, salvar a ficha soltaria a empresa. */
export function opcoesDeEmpresa(
  ctx: Ctx,
  atual: string | null = null,
): Promise<Resultado<{ id: string; nome: string }[]>> {
  return rodar(ctx, "trabalhar", "empresas.opcoes", async (trx) =>
    ok(
      await trx
        .selectFrom("empresas")
        .select(["id", "nome"])
        .where("workspace_id", "=", ctx.workspaceId)
        .orderBy((eb) => eb.case().when("id", "=", atual).then(0).else(1).end())
        .orderBy("nome_busca")
        .limit(500)
        .execute(),
    ),
  );
}
