import type { Metadata } from "next";
import Link from "next/link";
import { Atividades } from "@/app/_componentes/Atividades";
import { EntradasDeCampos } from "@/app/_componentes/CamposPersonalizados";
import { Formulario } from "@/app/_componentes/Formulario";
import { BotaoExcluir } from "@/app/_componentes/Paginacao";
import { exigir } from "@/app/_dados";
import { formatarReais } from "@/lib/dinheiro";
import { formatarTelefone } from "@/lib/telefone";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarCampos } from "@/server/crm/campos";
import { obterContato } from "@/server/crm/contatos";
import { opcoesDeEmpresa } from "@/server/crm/empresas";
import { acaoExcluir, acaoSalvarContato, acaoSalvarNegocio } from "../../actions";

export const metadata: Metadata = { title: "Contato" };

export default async function PaginaContato(props: PageProps<"/contatos/[id]">) {
  const { id } = await props.params;
  const { ctx } = await sessaoAtual();
  const { contato, negocios, eventos } = exigir(await obterContato(ctx, id));
  const empresas = exigir(await opcoesDeEmpresa(ctx, contato.empresa_id));
  const campos = exigir(await listarCampos(ctx, "contato"));
  return (
    <div className="pilha">
      <div className="cabecalho">
        <div>
          <p className="sutil">
            <Link href="/contatos">Contatos</Link>
          </p>
          <h1>{contato.nome}</h1>
          <p className="sutil">
            {[formatarTelefone(contato.telefone), contato.email].filter(Boolean).join(" · ")}
          </p>
        </div>
        <BotaoExcluir tipo="contato" id={contato.id} acao={acaoExcluir} />
      </div>
      <div className="duas">
        <div className="pilha">
          <section className="cartao">
            <h2>Dados</h2>
            <Formulario action={acaoSalvarContato} mensagemOk="Contato salvo.">
              <input type="hidden" name="id" value={contato.id} />
              <div className="linha-form">
                <label>
                  Nome
                  <input name="nome" required defaultValue={contato.nome} />
                </label>
                <label>
                  Telefone
                  <input name="telefone" type="tel" defaultValue={formatarTelefone(contato.telefone)} />
                </label>
                <label>
                  E-mail
                  <input name="email" type="email" defaultValue={contato.email ?? ""} />
                </label>
                <label>
                  Empresa
                  <select name="empresaId" defaultValue={contato.empresa_id ?? ""}>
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
                  <input name="origem" defaultValue={contato.origem ?? ""} />
                </label>
                <label>
                  Etiquetas (separadas por vírgula)
                  <input
                    name="etiquetas"
                    defaultValue={(contato.etiquetas ?? []).join(", ")}
                    placeholder="vip, quente"
                  />
                </label>
              </div>
              <label>
                Notas fixas
                <textarea name="notas" defaultValue={contato.notas ?? ""} />
              </label>
              <EntradasDeCampos defs={campos} valores={contato.campos ?? {}} />
            </Formulario>
          </section>
          <section className="cartao pilha">
            <h2>Negócios</h2>
            {negocios.length === 0 && <p className="sutil">Nenhum negócio com este contato.</p>}
            {negocios.map((n) => (
              <div key={n.id} className="botoes" style={{ justifyContent: "space-between" }}>
                <Link href={`/negocios/${n.id}`}>{n.titulo}</Link>
                <span className="sutil">
                  {n.etapa_nome} · {formatarReais(n.valor_centavos)}{" "}
                  {n.status !== "aberto" && <span className={`etiqueta ${n.status}`}>{n.status}</span>}
                </span>
              </div>
            ))}
            <details>
              <summary className="sutil" style={{ cursor: "pointer" }}>
                + Novo negócio com {contato.nome}
              </summary>
              <Formulario action={acaoSalvarNegocio} enviar="Criar negócio">
                <input type="hidden" name="contatoId" value={contato.id} />
                <input type="hidden" name="empresaId" value={contato.empresa_id ?? ""} />
                <div className="linha-form">
                  <label>
                    Título
                    <input name="titulo" required />
                  </label>
                  <label>
                    Valor (R$)
                    <input name="valor" inputMode="decimal" placeholder="0,00" />
                  </label>
                </div>
              </Formulario>
            </details>
          </section>
        </div>
        <Atividades
          ctx={ctx}
          alvo={{ contatoId: contato.id }}
          caminho={`/contatos/${contato.id}`}
          eventos={eventos}
        />
      </div>
    </div>
  );
}
