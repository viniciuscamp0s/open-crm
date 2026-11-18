import type { Metadata } from "next";
import Link from "next/link";
import { Formulario } from "@/app/_componentes/Formulario";
import { Busca, Paginacao } from "@/app/_componentes/Paginacao";
import { exigir, texto } from "@/app/_dados";
import { pode } from "@/lib/papeis";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarEmpresas } from "@/server/crm/empresas";
import { acaoSalvarEmpresa } from "../actions";

export const metadata: Metadata = { title: "Empresas" };

export default async function PaginaEmpresas(props: PageProps<"/empresas">) {
  const { ctx } = await sessaoAtual();
  const sp = await props.searchParams;
  const termo = texto(sp.q);
  const lista = exigir(await listarEmpresas(ctx, { termo, pagina: texto(sp.pagina) || 1 }));
  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>Empresas</h1>
        <div className="botoes">
          <Busca base="/empresas" termo={termo} placeholder="Nome, telefone ou e-mail" />
          {pode(ctx.papel, "exportar") && (
            <a className="botao secundario" href="/api/exportar/empresas">
              Exportar CSV
            </a>
          )}
        </div>
      </div>
      <details className="cartao">
        <summary>+ Nova empresa</summary>
        <Formulario action={acaoSalvarEmpresa} enviar="Criar empresa">
          <div className="linha-form">
            <label>
              Nome
              <input name="nome" required maxLength={200} />
            </label>
            <label>
              Site
              <input name="site" placeholder="https://" />
            </label>
            <label>
              Telefone
              <input name="telefone" type="tel" />
            </label>
            <label>
              E-mail
              <input name="email" type="email" />
            </label>
          </div>
        </Formulario>
      </details>
      <div className="cartao tabela-rolagem">
        {lista.itens.length === 0 ? (
          <p className="vazio">{termo ? "Nenhuma empresa encontrada." : "Nenhuma empresa ainda."}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Telefone</th>
                <th>E-mail</th>
                <th>Contatos</th>
              </tr>
            </thead>
            <tbody>
              {lista.itens.map((e) => (
                <tr key={e.id}>
                  <td>
                    <Link href={`/empresas/${e.id}`}>{e.nome}</Link>
                  </td>
                  <td>{e.telefone}</td>
                  <td>{e.email}</td>
                  <td>{e.contatos}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Paginacao base="/empresas" termo={termo} pagina={lista.pagina} temMais={lista.temMais} />
      </div>
    </div>
  );
}
