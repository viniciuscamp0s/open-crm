import type { Metadata } from "next";
import Link from "next/link";
import { Atividades } from "@/app/_componentes/Atividades";
import { EntradasDeCampos } from "@/app/_componentes/CamposPersonalizados";
import { Formulario } from "@/app/_componentes/Formulario";
import { BotaoExcluir } from "@/app/_componentes/Paginacao";
import { exigir, fuso } from "@/app/_dados";
import { formatarDataHora } from "@/lib/agenda";
import { centavosParaCampo, formatarReais } from "@/lib/dinheiro";
import { sessaoAtual } from "@/server/auth/sessao";
import { chavesObrigatoriasDaEtapa, listarCampos } from "@/server/crm/campos";
import { opcoesDeContato } from "@/server/crm/contatos";
import { opcoesDeEmpresa } from "@/server/crm/empresas";
import { listarFunis } from "@/server/crm/funis";
import { obterNegocio } from "@/server/crm/negocios";
import { listarMembros } from "@/server/espacos";
import { acaoExcluir, acaoFecharNegocio, acaoMoverPelaPagina, acaoSalvarNegocio } from "../../actions";

export const metadata: Metadata = { title: "Negócio" };

export default async function PaginaNegocio(props: PageProps<"/negocios/[id]">) {
  const { id } = await props.params;
  const { ctx } = await sessaoAtual();
  const { negocio, etapa, eventos } = exigir(await obterNegocio(ctx, id));
  const [contatos, empresas, membros, funis, campos] = await Promise.all([
    opcoesDeContato(ctx).then(exigir),
    opcoesDeEmpresa(ctx).then(exigir),
    listarMembros(ctx).then(exigir),
    listarFunis(ctx).then(exigir),
    listarCampos(ctx, "negocio").then(exigir),
  ]);
  const obrigatorios = exigir(await chavesObrigatoriasDaEtapa(ctx, etapa.id));
  const aberto = negocio.status === "aberto";
  return (
    <div className="pilha">
      <div className="cabecalho">
        <div>
          <p className="sutil">
            <Link href={`/negocios?funil=${negocio.funil_id}`}>Negócios</Link>
          </p>
          <h1>{negocio.titulo}</h1>
          <p className="sutil">
            <span className="etiqueta">
              <span className="bolinha" style={{ background: etapa.cor }} />
              {etapa.nome}
            </span>{" "}
            {formatarReais(negocio.valor_centavos)}{" "}
            {!aberto && (
              <span className={`etiqueta ${negocio.status}`}>
                {negocio.status === "ganho" ? "Ganho" : `Perdido: ${negocio.motivo_perda}`} em{" "}
                {formatarDataHora(negocio.fechado_em, fuso())}
              </span>
            )}
          </p>
        </div>
        <BotaoExcluir tipo="negocio" id={negocio.id} acao={acaoExcluir} />
      </div>
      <div className="duas">
        <div className="pilha">
          <section className="cartao pilha">
            <h2>Andamento</h2>
            {aberto ? (
              <>
                <Formulario action={acaoMoverPelaPagina} enviar="Mudar etapa">
                  <input type="hidden" name="id" value={negocio.id} />
                  <label>
                    Etapa
                    <select name="etapaId" defaultValue={etapa.id}>
                      {funis.map((f) => (
                        <optgroup key={f.id} label={f.nome}>
                          {f.etapas.map((e) => (
                            <option key={e.id} value={e.id}>
                              {e.nome}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                </Formulario>
                <div className="linha-form">
                  <Formulario action={acaoFecharNegocio} enviar="Marcar como ganho">
                    <input type="hidden" name="id" value={negocio.id} />
                    <input type="hidden" name="resultado" value="ganho" />
                  </Formulario>
                  <Formulario action={acaoFecharNegocio} enviar="Marcar como perdido">
                    <input type="hidden" name="id" value={negocio.id} />
                    <input type="hidden" name="resultado" value="perdido" />
                    <label>
                      Motivo da perda
                      <input name="motivo" required maxLength={500} placeholder="Preço, prazo, sumiu…" />
                    </label>
                  </Formulario>
                </div>
              </>
            ) : (
              <Formulario action={acaoFecharNegocio} enviar="Reabrir negócio">
                <input type="hidden" name="id" value={negocio.id} />
                <input type="hidden" name="resultado" value="aberto" />
              </Formulario>
            )}
          </section>
          <section className="cartao">
            <h2>Dados</h2>
            <Formulario action={acaoSalvarNegocio} mensagemOk="Negócio salvo.">
              <input type="hidden" name="id" value={negocio.id} />
              <div className="linha-form">
                <label>
                  Título
                  <input name="titulo" required defaultValue={negocio.titulo} />
                </label>
                <label>
                  Valor (R$)
                  <input
                    name="valor"
                    inputMode="decimal"
                    defaultValue={centavosParaCampo(negocio.valor_centavos)}
                  />
                </label>
                <label>
                  Contato
                  <select name="contatoId" defaultValue={negocio.contato_id ?? ""}>
                    <option value="">—</option>
                    {contatos.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Empresa
                  <select name="empresaId" defaultValue={negocio.empresa_id ?? ""}>
                    <option value="">—</option>
                    {empresas.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.nome}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Responsável
                  <select name="responsavelId" defaultValue={negocio.responsavel_id ?? ""}>
                    <option value="">—</option>
                    {membros.map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {m.nome}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Previsão de fechamento
                  <input
                    name="previsaoFechamento"
                    type="date"
                    defaultValue={negocio.previsao_fechamento ?? ""}
                  />
                </label>
              </div>
              <EntradasDeCampos defs={campos} valores={negocio.campos ?? {}} obrigatorios={obrigatorios} />
              {obrigatorios.size > 0 && <p className="sutil">* obrigatório nesta etapa</p>}
            </Formulario>
          </section>
        </div>
        <Atividades
          ctx={ctx}
          alvo={{ negocioId: negocio.id }}
          caminho={`/negocios/${negocio.id}`}
          eventos={eventos}
        />
      </div>
    </div>
  );
}
