import type { Metadata } from "next";
import Link from "next/link";
import { Formulario } from "@/app/_componentes/Formulario";
import { Busca, Paginacao } from "@/app/_componentes/Paginacao";
import { exigir, texto } from "@/app/_dados";
import { pode } from "@/lib/papeis";
import { formatarTelefone } from "@/lib/telefone";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarContatos } from "@/server/crm/contatos";
import { opcoesDeEmpresa } from "@/server/crm/empresas";
import { acaoSalvarContato } from "../actions";

export const metadata: Metadata = { title: "Contatos" };

export default async function PaginaContatos(props: PageProps<"/contatos">) {
  const { ctx } = await sessaoAtual();
  const sp = await props.searchParams;
  const termo = texto(sp.q);
  const lista = exigir(await listarContatos(ctx, { termo, pagina: texto(sp.pagina) || 1 }));
  const empresas = exigir(await opcoesDeEmpresa(ctx));
  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>Contatos</h1>
        <div className="botoes">
          <Busca base="/contatos" termo={termo} placeholder="Nome, telefone ou e-mail" />
          {pode(ctx.papel, "exportar") && (
            <a className="botao secundario" href="/api/exportar/contatos">
              Exportar CSV
            </a>
          )}
        </div>
      </div>
      <details className="cartao">
        <summary>+ Novo contato</summary>
        <Formulario action={acaoSalvarContato} enviar="Criar contato">
          <div className="linha-form">
            <label>
              Nome
              <input name="nome" required maxLength={200} />
            </label>
            <label>
              Telefone
              <input name="telefone" type="tel" placeholder="(11) 98888-7777" />
            </label>
            <label>
              E-mail
              <input name="email" type="email" />
            </label>
            <label>
              Empresa
              <select name="empresaId" defaultValue="">
                <option value="">—</option>
                {empresas.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nome}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Origem
              <input name="origem" placeholder="Indicação, Instagram, site…" />
            </label>
          </div>
        </Formulario>
      </details>
      <div className="cartao tabela-rolagem">
        {lista.itens.length === 0 ? (
          <p className="vazio">
            {termo
              ? "Nenhum contato encontrado com essa busca."
              : "Nenhum contato ainda. Crie o primeiro ou importe uma planilha."}
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Telefone</th>
                <th>E-mail</th>
                <th>Empresa</th>
                <th>Origem</th>
              </tr>
            </thead>
            <tbody>
              {lista.itens.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link href={`/contatos/${c.id}`}>{c.nome}</Link>
                  </td>
                  <td>{formatarTelefone(c.telefone)}</td>
                  <td>{c.email}</td>
                  <td>{c.empresa_nome}</td>
                  <td>{c.origem}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Paginacao base="/contatos" termo={termo} pagina={lista.pagina} temMais={lista.temMais} />
      </div>
    </div>
  );
}
