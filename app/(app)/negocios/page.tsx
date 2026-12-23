import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Atualizador } from "@/app/_componentes/Atualizador";
import { Formulario } from "@/app/_componentes/Formulario";
import { SeletorDeContato } from "@/app/_componentes/SeletorDeContato";
import { exigir, fuso, texto } from "@/app/_dados";
import { acaoVersao } from "@/app/(app)/conversas/actions";
import { pode } from "@/lib/papeis";
import { type FiltrosDoQuadro, filtrosParaQuery, lerFiltros } from "@/lib/quadro/filtros";
import { sessaoAtual } from "@/server/auth/sessao";
import type { Ctx } from "@/server/crm/base";
import { carregarQuadro } from "@/server/crm/quadro";
import { carregarSaude } from "@/server/crm/saude";
import { listarMembros } from "@/server/espacos";
import { acaoSalvarNegocio } from "../actions";
import { acaoBuscarContatos } from "./actions";
import { ChatLateral } from "./ChatLateral";
import { Filtros } from "./Filtros";
import { Quadro } from "./Quadro";
import { Saude } from "./Saude";

export const metadata: Metadata = { title: "Negócios" };

async function SaudeDoFunil(props: { ctx: Ctx; funilId: string; filtros: FiltrosDoQuadro }) {
  return <Saude saude={exigir(await carregarSaude(props.ctx, props.funilId, { filtros: props.filtros }))} />;
}

export default async function PaginaNegocios(props: PageProps<"/negocios">) {
  const { ctx } = await sessaoAtual();
  const sp = await props.searchParams;
  const filtros = lerFiltros(sp);
  const [quadro, membros] = await Promise.all([
    carregarQuadro(ctx, texto(sp.funil) || null, { filtros }).then(exigir),
    listarMembros(ctx).then(exigir),
  ]);
  const chave = `${quadro.funilId}?${filtrosParaQuery(filtros)}`;
  const total = quadro.colunas.reduce((soma, c) => soma + c.total, 0);
  return (
    <div className="tela-quadro">
      <Atualizador consultar={acaoVersao} />
      <div className="cabecalho">
        <h1>Negócios</h1>
        <div className="botoes">
          {quadro.funis.length > 1 &&
            quadro.funis.map((f) => (
              <Link
                key={f.id}
                prefetch={false}
                href={`/negocios?funil=${f.id}`}
                className={`botao pequeno ${f.id === quadro.funilId ? "" : "secundario"}`}
              >
                {f.nome}
              </Link>
            ))}
          {pode(ctx.papel, "exportar") && (
            <a className="botao secundario" href="/api/exportar/negocios">
              Exportar CSV
            </a>
          )}
        </div>
      </div>
      <details className="cartao novo-negocio">
        <summary>+ Novo negócio</summary>
        <Formulario
          action={acaoSalvarNegocio}
          enviar="Criar negócio"
          limparAoSalvar
          mensagemOk="Negócio criado."
        >
          <input type="hidden" name="voltar" value="quadro" />
          <div className="linha-form">
            <label>
              Título
              <input name="titulo" required maxLength={200} />
            </label>
            <label>
              Valor (R$)
              <input name="valor" inputMode="decimal" placeholder="0,00" />
            </label>
            <label>
              Etapa
              <select name="etapaId" defaultValue={quadro.colunas[0]?.etapa.id}>
                {quadro.colunas.map((c) => (
                  <option key={c.etapa.id} value={c.etapa.id}>
                    {c.etapa.nome}
                  </option>
                ))}
              </select>
            </label>
            <SeletorDeContato buscar={acaoBuscarContatos} />
            <label>
              Responsável
              <select name="responsavelId" defaultValue={ctx.userId}>
                <option value="">—</option>
                {membros.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.nome}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Previsão de fechamento
              <input name="previsaoFechamento" type="date" />
            </label>
          </div>
        </Formulario>
      </details>
      <Suspense fallback={<div className="saude saude-barra sutil">Saúde do funil…</div>}>
        <SaudeDoFunil ctx={ctx} funilId={quadro.funilId} filtros={filtros} />
      </Suspense>
      <Filtros
        membros={membros.map((m) => ({ id: m.user_id, nome: m.nome }))}
        etiquetas={quadro.opcoes.etiquetas}
        origens={quadro.opcoes.origens}
        total={total}
      />
      <div className="quadro-e-chat">
        <div className="quadro-lado">
          <Quadro
            key={chave}
            colunas={quadro.colunas}
            filtros={filtros}
            etiquetas={quadro.opcoes.etiquetas}
            fuso={fuso()}
          />
        </div>
        <ChatLateral fuso={fuso()} />
      </div>
    </div>
  );
}
