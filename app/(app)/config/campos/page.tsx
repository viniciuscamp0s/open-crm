import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/app/_componentes/Formulario";
import { exigir } from "@/app/_dados";
import { ROTULO_DO_TIPO, TIPOS_DE_CAMPO } from "@/lib/campos";
import { pode } from "@/lib/papeis";
import { sessaoAtual } from "@/server/auth/sessao";
import { lerMatrizObrigatorios, listarCampos } from "@/server/crm/campos";
import { listarFunis } from "@/server/crm/funis";
import { acaoCriarCampo, acaoEditarCampo, acaoObrigatorio } from "../actions";

export const metadata: Metadata = { title: "Campos personalizados" };

const ENTIDADES = [
  { valor: "contato", titulo: "Contatos" },
  { valor: "empresa", titulo: "Empresas" },
  { valor: "negocio", titulo: "Negócios" },
] as const;

export default async function PaginaCampos() {
  const { ctx } = await sessaoAtual();
  if (!pode(ctx.papel, "configurar")) redirect("/painel");
  const campos = Object.fromEntries(
    await Promise.all(
      ENTIDADES.map(async (e) => [e.valor, exigir(await listarCampos(ctx, e.valor, true))] as const),
    ),
  );
  const funis = exigir(await listarFunis(ctx));
  const matriz = exigir(await lerMatrizObrigatorios(ctx));
  return (
    <div className="pilha">
      <div className="cabecalho">
        <div>
          <p className="sutil">
            <Link href="/config">Configurações</Link>
          </p>
          <h1>Campos personalizados</h1>
        </div>
      </div>
      <section className="cartao">
        <h2>Novo campo</h2>
        <Formulario action={acaoCriarCampo} enviar="Criar campo" limparAoSalvar mensagemOk="Campo criado.">
          <div className="linha-form">
            <label>
              Onde
              <select name="entidade" defaultValue="negocio">
                {ENTIDADES.map((e) => (
                  <option key={e.valor} value={e.valor}>
                    {e.titulo}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nome do campo
              <input name="rotulo" required maxLength={60} placeholder="Origem do lead" />
            </label>
            <label>
              Tipo
              <select name="tipo" defaultValue="texto">
                {TIPOS_DE_CAMPO.map((t) => (
                  <option key={t} value={t}>
                    {ROTULO_DO_TIPO[t]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Opções (só para Seleção, uma por linha)
            <textarea name="opcoes" placeholder={"Indicação\nInstagram\nSite"} />
          </label>
        </Formulario>
      </section>
      {ENTIDADES.map((e) => (
        <section key={e.valor} className="cartao pilha">
          <h2>{e.titulo}</h2>
          {(campos[e.valor] ?? []).length === 0 && <p className="sutil">Nenhum campo.</p>}
          {(campos[e.valor] ?? []).map((c) => (
            <Formulario key={c.id} action={acaoEditarCampo} enviar="Salvar" className="botoes">
              <input type="hidden" name="id" value={c.id} />
              <input
                name="rotulo"
                defaultValue={c.rotulo}
                required
                maxLength={60}
                aria-label="Nome"
                style={{ maxWidth: 220 }}
              />
              <span className="etiqueta">{ROTULO_DO_TIPO[c.tipo]}</span>
              <code className="sutil">{c.chave}</code>
              {c.tipo === "selecao" && (
                <input
                  name="opcoesNovas"
                  placeholder={`+ opção (${c.opcoes.map((o) => o.rotulo).join(", ")})`}
                  aria-label="Nova opção"
                  style={{ maxWidth: 260 }}
                />
              )}
              <label className="marcar">
                <input type="checkbox" name="arquivado" defaultChecked={c.arquivado} /> Arquivado
              </label>
            </Formulario>
          ))}
        </section>
      ))}
      <section className="cartao pilha">
        <h2>Obrigatório por etapa</h2>
        <p className="sutil">
          Marque o campo de negócio que precisa estar preenchido para o negócio entrar na etapa (e para
          ganhar).
        </p>
        {funis.map((f) => (
          <div key={f.id} className="tabela-rolagem">
            <h3>{f.nome}</h3>
            <table>
              <thead>
                <tr>
                  <th>Campo</th>
                  {f.etapas.map((et) => (
                    <th key={et.id}>{et.nome}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(campos.negocio ?? [])
                  .filter((c) => !c.arquivado)
                  .map((c) => (
                    <tr key={c.id}>
                      <td>{c.rotulo}</td>
                      {f.etapas.map((et) => {
                        const marcado = matriz.has(`${c.id}:${et.id}`);
                        return (
                          <td key={et.id}>
                            <form action={acaoObrigatorio}>
                              <input type="hidden" name="campoId" value={c.id} />
                              <input type="hidden" name="etapaId" value={et.id} />
                              <input type="hidden" name="obrigatorio" value={marcado ? "0" : "1"} />
                              <button
                                type="submit"
                                className={`botao pequeno ${marcado ? "" : "secundario"}`}
                                aria-pressed={marcado}
                              >
                                {marcado ? "Obrigatório" : "—"}
                              </button>
                            </form>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>
    </div>
  );
}
