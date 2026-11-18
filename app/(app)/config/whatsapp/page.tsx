import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { exigir, fuso } from "@/app/_dados";
import { formatarDataHora } from "@/lib/agenda";
import { pode } from "@/lib/papeis";
import { formatarTelefone } from "@/lib/telefone";
import { sessaoAtual } from "@/server/auth/sessao";
import { situacaoDoCanal } from "@/server/whatsapp/canal";
import { acaoAtualizarEstado, acaoConectar, acaoDesconectar } from "./actions";
import { Conexao } from "./Conexao";

export const metadata: Metadata = { title: "WhatsApp" };

const ROTULO = { conectado: "Conectado", conectando: "Aguardando o celular", desconectado: "Desconectado" };

export default async function PaginaWhatsapp() {
  const { ctx } = await sessaoAtual();
  if (!pode(ctx.papel, "configurar")) redirect("/painel");
  const s = exigir(await situacaoDoCanal(ctx));
  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>WhatsApp</h1>
        <div className="botoes">
          <Link className="botao secundario" href="/config/sdr">
            Agente SDR
          </Link>
          <Link className="botao secundario" href="/config/follow-up">
            Follow-up
          </Link>
        </div>
      </div>
      {!s.configurado ? (
        <section className="cartao">
          <h2>WhatsApp não configurado nesta instalação</h2>
          <p>
            O WhatsApp passa pela Evolution API, que roda ao lado do CRM. Quem instala define <code>EVOLUTION_URL</code> e{" "}
            <code>EVOLUTION_API_KEY</code> no <code>.env</code> e reinicia. O passo a passo está em <code>docs/canais.md</code>.
          </p>
        </section>
      ) : (
        <>
          <section className="cartao">
            <h2>Situação</h2>
            <p>
              <strong>{ROTULO[s.canal?.estado ?? "desconectado"]}</strong>
              {s.canal?.numero ? ` · ${formatarTelefone(s.canal.numero)}` : ""}
              {s.canal?.ultimoEventoEm ? ` · último aviso recebido ${formatarDataHora(s.canal.ultimoEventoEm, fuso())}` : ""}
            </p>
            {s.canal?.estado === "conectado" && (
              <form action={acaoDesconectar}>
                <button type="submit" className="botao secundario">
                  Desconectar
                </button>
              </form>
            )}
          </section>
          {s.canal?.estado !== "conectado" && (
            <section className="cartao">
              <h2>Conectar</h2>
              <p className="sutil">
                Use um número só para o atendimento. O CRM conversa um a um: grupos, listas de transmissão e status são
                ignorados.
              </p>
              <Conexao conectar={acaoConectar} atualizar={acaoAtualizarEstado} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
