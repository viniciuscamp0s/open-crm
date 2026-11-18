import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Formulario } from "@/app/_componentes/Formulario";
import { portaAberta } from "@/server/auth/primeiro-acesso";
import { primeiroAcesso } from "../actions";

export const metadata: Metadata = { title: "Primeiro acesso" };

export default async function PaginaPrimeiroAcesso() {
  if (!(await portaAberta())) redirect("/entrar");
  return (
    <main className="centro">
      <div className="cartao pilha">
        <h1>Primeiro acesso</h1>
        <p className="sutil">
          Crie a conta de quem administra esta instalação. A chave do primeiro acesso aparece no log do
          servidor (no Docker: <code>docker compose logs app</code>). Depois desta tela, a porta fecha.
        </p>
        <Formulario action={primeiroAcesso} enviar="Criar conta e entrar">
          <label>
            Chave do primeiro acesso
            <input
              name="chave"
              className="chave"
              placeholder="XXXX-XXXX-XXXX-XXXX"
              autoComplete="off"
              required
            />
          </label>
          <label>
            Seu nome
            <input name="nome" autoComplete="name" required />
          </label>
          <label>
            E-mail
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Senha (mínimo 8 caracteres)
            <input name="senha" type="password" autoComplete="new-password" required minLength={8} />
          </label>
          <label>
            Nome da sua empresa
            <input name="nomeEspaco" required maxLength={120} />
          </label>
        </Formulario>
      </div>
    </main>
  );
}
