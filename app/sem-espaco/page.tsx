import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { sair } from "@/app/(entrada)/actions";
import { exigirUsuario } from "@/server/auth/sessao";
import { espacosDoUsuario } from "@/server/espacos";

export const metadata: Metadata = { title: "Sem espaço de trabalho" };

export default async function PaginaSemEspaco() {
  const usuario = await exigirUsuario();
  if ((await espacosDoUsuario(usuario.id)).length > 0) redirect("/painel");
  return (
    <main className="centro">
      <div className="cartao pilha">
        <h1>Olá, {usuario.nome}</h1>
        <p>
          Você ainda não participa de nenhum espaço de trabalho. Peça um link de convite a quem administra o
          CRM.
        </p>
        <form action={sair}>
          <button type="submit" className="botao secundario">
            Sair
          </button>
        </form>
      </div>
    </main>
  );
}
