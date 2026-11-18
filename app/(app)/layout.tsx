import Link from "next/link";
import type { ReactNode } from "react";
import { type ItemNav, Navegacao } from "@/app/_componentes/Navegacao";
import { sair, trocarEspaco } from "@/app/(entrada)/actions";
import { pode } from "@/lib/papeis";
import { sessaoAtual } from "@/server/auth/sessao";
import { marcaAtual } from "@/server/instalacao";

// Moldura de toda tela interna. A assinatura do rodapé é do projeto (licença MIT): fica discreta e sempre.

export default async function LayoutInterno({ children }: { children: ReactNode }) {
  const sessao = await sessaoAtual();
  const marca = await marcaAtual();
  const papel = sessao.espaco.papel;
  const itens: ItemNav[] = [
    { href: "/painel", rotulo: "Painel" },
    { href: "/negocios", rotulo: "Negócios" },
    { href: "/conversas", rotulo: "Conversas" },
    { href: "/contatos", rotulo: "Contatos" },
    { href: "/empresas", rotulo: "Empresas" },
    { href: "/tarefas", rotulo: "Tarefas" },
    ...(pode(papel, "importar") ? [{ href: "/importar", rotulo: "Importar" }] : []),
    ...(pode(papel, "configurar") || sessao.donoDaInstalacao
      ? [{ href: "/config", rotulo: "Configurações" }]
      : []),
  ];
  return (
    <div className="shell">
      <aside className="lateral">
        <Link href="/painel" className="marca">
          {marca.logo ? (
            <img src={marca.logo} alt={marca.nome} />
          ) : (
            <span className="ponto">{marca.nome.slice(0, 1)}</span>
          )}
          {!marca.logo && <span>{marca.nome}</span>}
        </Link>
        {sessao.espacos.length > 1 && (
          <form action={trocarEspaco}>
            <label>
              Espaço de trabalho
              <select name="espaco" defaultValue={sessao.espaco.id}>
                {sessao.espacos.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nome}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="botao secundario pequeno" style={{ marginTop: 6 }}>
              Trocar
            </button>
          </form>
        )}
        <Navegacao itens={itens} />
        <div className="rodape">
          <span title={sessao.usuario.email}>
            {sessao.usuario.nome} · {sessao.espaco.nome}
          </span>
          <form action={sair}>
            <button type="submit" className="botao secundario pequeno">
              Sair
            </button>
          </form>
        </div>
      </aside>
      <main className="conteudo">
        {children}
        <footer className="assinatura">
          Criado por{" "}
          <a href="https://github.com/viniciuscamp0s" target="_blank" rel="noreferrer">
            viniciuscamp0s_
          </a>
        </footer>
      </main>
    </div>
  );
}
