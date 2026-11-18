import "server-only";
import { exibirValor } from "@/lib/campos";
import { escreverCsv } from "@/lib/csv";
import { ok, type Resultado } from "@/lib/resultado";
import { formatarTelefone } from "@/lib/telefone";
import { type Ctx, rodar } from "./base";
import { lerDefinicoes, paraDefinicao } from "./campos";

// Exportação em CSV (BOM + ";", abre certo no Excel em português), com uma coluna por campo personalizado.
// Teto de linhas para não segurar a memória do servidor; quem passa disso exporta pela API (etapa 3).

export const LINHAS_MAXIMAS_EXPORTACAO = 50_000;
export const ENTIDADES_EXPORTAVEIS = ["contatos", "empresas", "negocios"] as const;
export type EntidadeExportavel = (typeof ENTIDADES_EXPORTAVEIS)[number];

const reais = (centavos: number) => (centavos / 100).toFixed(2).replace(".", ",");

export function exportarCsv(
  ctx: Ctx,
  entidade: EntidadeExportavel,
): Promise<Resultado<{ csv: string; linhas: number }>> {
  return rodar(ctx, "exportar", "exportar.csv", async (trx) => {
    const ws = ctx.workspaceId;
    const singular = ({ contatos: "contato", empresas: "empresa", negocios: "negocio" } as const)[entidade];
    const defs = (await lerDefinicoes(trx, ws, singular)).map(paraDefinicao);
    const extras = (campos: Record<string, unknown> | null) =>
      defs.map((d) => exibirValor(d, campos?.[d.chave]));
    const rotulosExtras = defs.map((d) => d.rotulo);

    if (entidade === "contatos") {
      const linhas = await trx
        .selectFrom("contatos as c")
        .leftJoin("empresas as e", (j) =>
          j.onRef("e.id", "=", "c.empresa_id").onRef("e.workspace_id", "=", "c.workspace_id"),
        )
        .select([
          "c.id",
          "c.nome",
          "c.telefone",
          "c.email",
          "c.origem",
          "c.notas",
          "c.campos",
          "c.criado_em",
          "e.nome as empresa",
        ])
        .where("c.workspace_id", "=", ws)
        .orderBy("c.criado_em")
        .limit(LINHAS_MAXIMAS_EXPORTACAO)
        .execute();
      const csv = escreverCsv(
        ["id", "Nome", "Telefone", "E-mail", "Empresa", "Origem", "Notas", "Criado em", ...rotulosExtras],
        linhas.map((l) => [
          l.id,
          l.nome,
          formatarTelefone(l.telefone),
          l.email,
          l.empresa,
          l.origem,
          l.notas,
          l.criado_em,
          ...extras(l.campos),
        ]),
      );
      return ok({ csv, linhas: linhas.length });
    }
    if (entidade === "empresas") {
      const linhas = await trx
        .selectFrom("empresas")
        .select(["id", "nome", "site", "telefone", "email", "notas", "campos", "criado_em"])
        .where("workspace_id", "=", ws)
        .orderBy("criado_em")
        .limit(LINHAS_MAXIMAS_EXPORTACAO)
        .execute();
      const csv = escreverCsv(
        ["id", "Nome", "Site", "Telefone", "E-mail", "Notas", "Criado em", ...rotulosExtras],
        linhas.map((l) => [
          l.id,
          l.nome,
          l.site,
          l.telefone,
          l.email,
          l.notas,
          l.criado_em,
          ...extras(l.campos),
        ]),
      );
      return ok({ csv, linhas: linhas.length });
    }
    const linhas = await trx
      .selectFrom("negocios as n")
      .innerJoin("etapas as et", (j) =>
        j.onRef("et.id", "=", "n.etapa_id").onRef("et.workspace_id", "=", "n.workspace_id"),
      )
      .innerJoin("funis as f", (j) =>
        j.onRef("f.id", "=", "n.funil_id").onRef("f.workspace_id", "=", "n.workspace_id"),
      )
      .leftJoin("contatos as c", (j) =>
        j.onRef("c.id", "=", "n.contato_id").onRef("c.workspace_id", "=", "n.workspace_id"),
      )
      .leftJoin("empresas as e", (j) =>
        j.onRef("e.id", "=", "n.empresa_id").onRef("e.workspace_id", "=", "n.workspace_id"),
      )
      .leftJoin("user as u", "u.id", "n.responsavel_id")
      .select([
        "n.id",
        "n.titulo",
        "n.valor_centavos",
        "n.status",
        "n.motivo_perda",
        "n.previsao_fechamento",
        "n.fechado_em",
        "n.criado_em",
        "n.campos",
        "f.nome as funil",
        "et.nome as etapa",
        "c.nome as contato",
        "e.nome as empresa",
        "u.name as responsavel",
      ])
      .where("n.workspace_id", "=", ws)
      .orderBy("n.criado_em")
      .limit(LINHAS_MAXIMAS_EXPORTACAO)
      .execute();
    const csv = escreverCsv(
      [
        "id",
        "Título",
        "Valor (R$)",
        "Status",
        "Motivo da perda",
        "Funil",
        "Etapa",
        "Contato",
        "Empresa",
        "Responsável",
        "Previsão",
        "Fechado em",
        "Criado em",
        ...rotulosExtras,
      ],
      linhas.map((l) => [
        l.id,
        l.titulo,
        reais(l.valor_centavos),
        l.status,
        l.motivo_perda,
        l.funil,
        l.etapa,
        l.contato,
        l.empresa,
        l.responsavel,
        l.previsao_fechamento,
        l.fechado_em,
        l.criado_em,
        ...extras(l.campos),
      ]),
    );
    return ok({ csv, linhas: linhas.length });
  });
}
