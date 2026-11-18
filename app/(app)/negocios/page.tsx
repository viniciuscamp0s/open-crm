import type { Metadata } from "next";
import Link from "next/link";
import { Formulario } from "@/app/_componentes/Formulario";
import { exigir, texto } from "@/app/_dados";
import { pode } from "@/lib/papeis";
import { sessaoAtual } from "@/server/auth/sessao";
import { opcoesDeContato } from "@/server/crm/contatos";
import { carregarQuadro } from "@/server/crm/quadro";
import { listarMembros } from "@/server/espacos";
import { acaoSalvarNegocio } from "../actions";
import { Quadro } from "./Quadro";

export const metadata: Metadata = { title: "Negócios" };

export default async function PaginaNegocios(props: PageProps<"/negocios">) {
  const { ctx } = await sessaoAtual();
  const sp = await props.searchParams;
  const quadro = exigir(await carregarQuadro(ctx, texto(sp.funil) || null));
  const contatos = exigir(await opcoesDeContato(ctx));
  const membros = exigir(await listarMembros(ctx));
  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>Negócios</h1>
        <div className="botoes">
          {quadro.funis.length > 1 &&
            quadro.funis.map((f) => (
              <Link
                key={f.id}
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
      <details className="cartao">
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
            <label>
              Contato
              <select name="contatoId" defaultValue="">
                <option value="">—</option>
                {contatos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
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
      <Quadro colunas={quadro.colunas} />
    </div>
  );
}
