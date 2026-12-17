import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/app/_componentes/Formulario";
import { exigir } from "@/app/_dados";
import { PAPEIS, pode, ROTULO_DO_PAPEL } from "@/lib/papeis";
import { listarConvitesPendentes } from "@/server/auth/convites";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarMembros } from "@/server/espacos";
import { marcaAtual } from "@/server/instalacao";
import {
  acaoCancelarConvite,
  acaoCriarEspaco,
  acaoMarca,
  acaoMudarPapel,
  acaoRemoverMembro,
  acaoRenomearEspaco,
} from "./actions";
import { EntradaLogo, NovoConvite } from "./Clientes";

export const metadata: Metadata = { title: "Configurações" };

export default async function PaginaConfig() {
  const sessao = await sessaoAtual();
  const { ctx } = sessao;
  const configura = pode(ctx.papel, "configurar");
  if (!configura && !sessao.donoDaInstalacao) redirect("/painel");
  const marca = await marcaAtual();
  const membros = exigir(await listarMembros(ctx));
  const convites = pode(ctx.papel, "gerir_equipe") ? exigir(await listarConvitesPendentes(ctx)) : [];
  const base = process.env.APP_URL || "http://localhost:3000";
  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>Configurações</h1>
        {configura && (
          <div className="botoes">
            <Link className="botao secundario" href="/config/funis">
              Funis e etapas
            </Link>
            <Link className="botao secundario" href="/config/campos">
              Campos personalizados
            </Link>
            <Link className="botao secundario" href="/config/whatsapp">
              WhatsApp
            </Link>
            <Link className="botao secundario" href="/config/meta">
              Cadastro da Meta
            </Link>
            <Link className="botao secundario" href="/config/sdr">
              Agente SDR
            </Link>
            <Link className="botao secundario" href="/config/follow-up">
              Follow-up
            </Link>
            <Link className="botao secundario" href="/config/automacoes">
              Automações
            </Link>
            <Link className="botao secundario" href="/config/integracoes">
              Integrações
            </Link>
          </div>
        )}
      </div>

      {sessao.donoDaInstalacao && (
        <section className="cartao">
          <h2>Marca</h2>
          <p className="sutil">Nome, logo e cor que aparecem para todos nesta instalação.</p>
          <Formulario action={acaoMarca} mensagemOk="Marca salva.">
            <div className="linha-form">
              <label>
                Nome
                <input name="nome" required maxLength={60} defaultValue={marca.nome} />
              </label>
              <label>
                Cor principal
                <input name="cor" type="color" defaultValue={marca.cor} />
              </label>
              <EntradaLogo />
            </div>
            {marca.logo && (
              <label className="marcar">
                <input type="checkbox" name="removerLogo" /> Remover a logo atual
              </label>
            )}
          </Formulario>
        </section>
      )}

      <section className="cartao pilha">
        <h2>Espaço de trabalho</h2>
        {pode(ctx.papel, "renomear_espaco") ? (
          <Formulario action={acaoRenomearEspaco} mensagemOk="Nome salvo.">
            <label>
              Nome do espaço
              <input name="nome" required maxLength={120} defaultValue={sessao.espaco.nome} />
            </label>
          </Formulario>
        ) : (
          <p>{sessao.espaco.nome}</p>
        )}
        {sessao.donoDaInstalacao && (
          <details>
            <summary className="sutil" style={{ cursor: "pointer" }}>
              + Criar outro espaço de trabalho (dados totalmente separados)
            </summary>
            <Formulario
              action={acaoCriarEspaco}
              enviar="Criar espaço"
              mensagemOk="Espaço criado. Troque para ele no menu lateral."
            >
              <label>
                Nome
                <input name="nome" required maxLength={120} />
              </label>
            </Formulario>
          </details>
        )}
      </section>

      {pode(ctx.papel, "gerir_equipe") && (
        <section className="cartao pilha">
          <h2>Equipe</h2>
          <div className="tabela-rolagem">
            <table>
              <thead>
                <tr>
                  <th>Pessoa</th>
                  <th>Papel</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {membros.map((m) => (
                  <tr key={m.user_id}>
                    <td>
                      {m.nome}
                      <div className="sutil">{m.email}</div>
                    </td>
                    <td>
                      <Formulario action={acaoMudarPapel} enviar="Mudar" className="botoes">
                        <input type="hidden" name="userId" value={m.user_id} />
                        <select
                          name="papel"
                          defaultValue={m.papel}
                          aria-label={`Papel de ${m.nome}`}
                          style={{ maxWidth: 140 }}
                        >
                          {PAPEIS.map((p) => (
                            <option key={p} value={p}>
                              {ROTULO_DO_PAPEL[p]}
                            </option>
                          ))}
                        </select>
                      </Formulario>
                    </td>
                    <td>
                      {m.user_id !== ctx.userId && (
                        <form action={acaoRemoverMembro}>
                          <input type="hidden" name="userId" value={m.user_id} />
                          <button type="submit" className="botao perigo pequeno">
                            Remover
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Convidar</h3>
          <NovoConvite base={base} podeAdmin={ctx.papel !== "membro"} />
          {convites.length > 0 && (
            <>
              <h3>Convites pendentes</h3>
              {convites.map((c) => (
                <form key={c.id} action={acaoCancelarConvite} className="botoes">
                  <input type="hidden" name="id" value={c.id} />
                  <span>
                    {ROTULO_DO_PAPEL[c.papel]} · vence em {new Date(c.expira_em).toLocaleDateString("pt-BR")}
                  </span>
                  <button type="submit" className="botao secundario pequeno">
                    Cancelar
                  </button>
                </form>
              ))}
            </>
          )}
        </section>
      )}
    </div>
  );
}
