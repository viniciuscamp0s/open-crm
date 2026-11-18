import type { Metadata } from "next";
import Link from "next/link";
import { Formulario } from "@/app/_componentes/Formulario";
import { aceitarComContaNova, aceitarLogado } from "@/app/(entrada)/actions";
import { ROTULO_DO_PAPEL } from "@/lib/papeis";
import { lerConvite } from "@/server/auth/convites";
import { usuarioAtual } from "@/server/auth/sessao";

export const metadata: Metadata = { title: "Convite" };

export default async function PaginaConvite(props: PageProps<"/convite/[token]">) {
  const { token } = await props.params;
  const convite = await lerConvite(token);
  const usuario = await usuarioAtual();
  if (!convite) {
    return (
      <main className="centro">
        <div className="cartao pilha">
          <h1>Convite inválido</h1>
          <p>Este link já foi usado, venceu ou foi cancelado. Peça um novo a quem convidou.</p>
          <Link className="botao secundario" href="/entrar">
            Ir para a entrada
          </Link>
        </div>
      </main>
    );
  }
  return (
    <main className="centro">
      <div className="cartao pilha">
        <h1>Entrar em {convite.espacoNome}</h1>
        <p className="sutil">Você foi convidado como {ROTULO_DO_PAPEL[convite.papel]}.</p>
        {usuario ? (
          <Formulario action={aceitarLogado} enviar={`Aceitar como ${usuario.nome}`}>
            <input type="hidden" name="token" value={token} />
          </Formulario>
        ) : (
          <>
            <Formulario action={aceitarComContaNova} enviar="Criar conta e entrar">
              <input type="hidden" name="token" value={token} />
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
            </Formulario>
            <p className="sutil">
              Já tem conta? <Link href={`/entrar?voltar=/convite/${token}`}>Entre</Link> e abra o link de
              novo.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
