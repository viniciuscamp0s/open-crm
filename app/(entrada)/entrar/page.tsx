import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Formulario } from "@/app/_componentes/Formulario";
import { portaAberta } from "@/server/auth/primeiro-acesso";
import { usuarioAtual } from "@/server/auth/sessao";
import { marcaAtual } from "@/server/instalacao";
import { entrar } from "../actions";

export const metadata: Metadata = { title: "Entrar" };

export default async function PaginaEntrar(props: PageProps<"/entrar">) {
  if (await portaAberta()) redirect("/primeiro-acesso");
  if (await usuarioAtual()) redirect("/painel");
  const { voltar } = await props.searchParams;
  const marca = await marcaAtual();
  return (
    <main className="centro">
      <div className="cartao pilha">
        <div className="marca">
          {marca.logo ? (
            <img src={marca.logo} alt={marca.nome} />
          ) : (
            <span className="ponto">{marca.nome.slice(0, 1)}</span>
          )}
          <span>{marca.nome}</span>
        </div>
        <h1>Entrar</h1>
        <Formulario action={entrar} enviar="Entrar">
          <input type="hidden" name="voltar" value={typeof voltar === "string" ? voltar : ""} />
          <label>
            E-mail
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Senha
            <input name="senha" type="password" autoComplete="current-password" required minLength={8} />
          </label>
        </Formulario>
        <p className="sutil">Sem conta? Peça um convite a quem administra este CRM.</p>
      </div>
    </main>
  );
}
