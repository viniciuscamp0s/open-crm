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
import { obterEmpresa } from "@/server/crm/empresas";
import { acaoExcluir, acaoSalvarEmpresa } from "../../actions";

export const metadata: Metadata = { title: "Empresa" };

export default async function PaginaEmpresa(props: PageProps<"/empresas/[id]">) {
  const { id } = await props.params;
  const { ctx } = await sessaoAtual();
  const { empresa, contatos, negocios, eventos } = exigir(await obterEmpresa(ctx, id));
  const campos = exigir(await listarCampos(ctx, "empresa"));
  return (
    <div className="pilha">
      <div className="cabecalho">
        <div>
          <p className="sutil">
            <Link href="/empresas">Empresas</Link>
          </p>
          <h1>{empresa.nome}</h1>
        </div>
        <BotaoExcluir tipo="empresa" id={empresa.id} acao={acaoExcluir} />
      </div>
      <div className="duas">
        <div className="pilha">
          <section className="cartao">
            <h2>Dados</h2>
            <Formulario action={acaoSalvarEmpresa} mensagemOk="Empresa salva.">
              <input type="hidden" name="id" value={empresa.id} />
              <div className="linha-form">
                <label>
                  Nome
                  <input name="nome" required defaultValue={empresa.nome} />
                </label>
                <label>
                  Site
                  <input name="site" defaultValue={empresa.site ?? ""} />
                </label>
                <label>
                  Telefone
                  <input name="telefone" defaultValue={empresa.telefone ?? ""} />
                </label>
                <label>
                  E-mail
                  <input name="email" type="email" defaultValue={empresa.email ?? ""} />
                </label>
              </div>
              <label>
                Notas fixas
                <textarea name="notas" defaultValue={empresa.notas ?? ""} />
              </label>
              <EntradasDeCampos defs={campos} valores={empresa.campos ?? {}} />
            </Formulario>
          </section>
          <section className="cartao pilha">
            <h2>Contatos</h2>
            {contatos.length === 0 && (
              <p className="sutil">Nenhum contato ligado. Ligue pela tela do contato.</p>
            )}
            {contatos.map((c) => (
              <div key={c.id} className="botoes" style={{ justifyContent: "space-between" }}>
                <Link href={`/contatos/${c.id}`}>{c.nome}</Link>
                <span className="sutil">
                  {[formatarTelefone(c.telefone), c.email].filter(Boolean).join(" · ")}
                </span>
              </div>
            ))}
          </section>
          <section className="cartao pilha">
            <h2>Negócios</h2>
            {negocios.length === 0 && <p className="sutil">Nenhum negócio com esta empresa.</p>}
            {negocios.map((n) => (
              <div key={n.id} className="botoes" style={{ justifyContent: "space-between" }}>
                <Link href={`/negocios/${n.id}`}>{n.titulo}</Link>
                <span className="sutil">
                  {n.etapa_nome} · {formatarReais(n.valor_centavos)}
                </span>
              </div>
            ))}
          </section>
        </div>
        <Atividades
          ctx={ctx}
          alvo={{ empresaId: empresa.id }}
          caminho={`/empresas/${empresa.id}`}
          eventos={eventos}
        />
      </div>
    </div>
  );
}
