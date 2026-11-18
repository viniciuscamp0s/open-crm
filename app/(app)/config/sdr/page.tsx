import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/app/_componentes/Formulario";
import { exigir } from "@/app/_dados";
import { pode } from "@/lib/papeis";
import { formatarTelefone } from "@/lib/telefone";
import { sessaoAtual } from "@/server/auth/sessao";
import { lerConfigSdr } from "@/server/sdr/config";
import { MODELO_PADRAO } from "@/server/sdr/ia";
import { acaoAdicionarFaq, acaoAdicionarPdf, acaoExcluirItem, acaoSalvarSdr } from "./actions";

export const metadata: Metadata = { title: "Agente SDR" };

const mil = (n: number) => n.toLocaleString("pt-BR");

export default async function PaginaSdr() {
  const { ctx } = await sessaoAtual();
  if (!pode(ctx.papel, "configurar")) redirect("/painel");
  const c = exigir(await lerConfigSdr(ctx));
  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>Agente SDR</h1>
        <div className="botoes">
          <Link className="botao secundario" href="/config/whatsapp">
            WhatsApp
          </Link>
          <Link className="botao secundario" href="/config/follow-up">
            Follow-up
          </Link>
        </div>
      </div>
      <p className="sutil">
        O SDR responde no WhatsApp com IA, usando só o que está nas instruções e na base abaixo. Preço ou link que não
        estiver escrito aqui é barrado antes de sair, e a conversa passa para a equipe. Comece em modo teste, com o seu
        número.
      </p>

      <section className="cartao">
        <h2>Gasto de hoje</h2>
        <p>
          <strong>
            {mil(c.hoje.usados)} de {mil(c.hoje.teto)} tokens ({c.hoje.porcento}%)
          </strong>
          {c.hoje.atingido ? " · teto atingido: o SDR fica quieto até o dia virar" : ""}
        </p>
        <div className="tabela-rolagem">
          <table>
            <thead>
              <tr>
                <th>Dia</th>
                <th>Tokens</th>
                <th>Chamadas à IA</th>
              </tr>
            </thead>
            <tbody>
              {c.dias.map((d) => (
                <tr key={d.dia}>
                  <td>{d.dia.split("-").reverse().join("/")}</td>
                  <td>{mil(d.tokens)}</td>
                  <td>{d.chamadas}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="cartao">
        <h2>Configuração</h2>
        <Formulario action={acaoSalvarSdr} mensagemOk="SDR salvo.">
          <label>
            <input type="checkbox" name="ligado" defaultChecked={c.ligado} /> SDR ligado
          </label>
          <div className="linha-form">
            <label>
              Modo
              <select name="modo" defaultValue={c.modo}>
                <option value="teste">Teste: responde só aos números de teste</option>
                <option value="real">Real: responde a todos</option>
              </select>
            </label>
            <label>
              Números de teste (separados por vírgula)
              <input
                name="numerosTeste"
                defaultValue={c.numerosTeste.map(formatarTelefone).join(", ")}
                placeholder="(11) 98888-7777"
              />
            </label>
          </div>
          <div className="linha-form">
            <label>
              Provedor de IA
              <select name="provedor" defaultValue={c.provedor}>
                <option value="anthropic">Anthropic (Claude)</option>
                <option value="openai">OpenAI</option>
              </select>
            </label>
            <label>
              Modelo (vazio = padrão do provedor)
              <input
                name="modelo"
                defaultValue={c.modelo}
                placeholder={`${MODELO_PADRAO.anthropic} ou ${MODELO_PADRAO.openai}`}
              />
            </label>
          </div>
          <label>
            Chave da API do provedor {c.temChave ? "(salva; deixe vazio para manter)" : "(ainda não salva)"}
            <input name="chave" type="password" autoComplete="off" />
          </label>
          <div className="linha-form">
            <label>
              Nome de quem atende
              <input name="nomeAtendente" maxLength={80} defaultValue={c.nomeAtendente} placeholder="Ana" />
            </label>
            <label>
              Teto de tokens por dia
              <input name="tetoTokensDia" type="number" min={1000} step={1000} defaultValue={c.tetoTokensDia} />
            </label>
          </div>
          <label>
            Instruções da empresa (o que vende, para quem, tom, o que perguntar, quando passar para a equipe)
            <textarea name="prompt" rows={10} maxLength={20000} defaultValue={c.prompt} />
          </label>
        </Formulario>
      </section>

      <section className="cartao">
        <h2>Base de conhecimento</h2>
        <p className="sutil">
          {mil(c.baseCaracteres)} caracteres.
          {c.baseCortada ? " Passou do limite de 60.000: o final da base não é lido pelo SDR. Resuma ou apague itens." : ""}
        </p>
        {c.base.length > 0 && (
          <div className="tabela-rolagem">
            <table>
              <tbody>
                {c.base.map((b) => (
                  <tr key={b.id}>
                    <td>{b.tipo === "faq" ? "Pergunta" : "PDF"}</td>
                    <td>{b.titulo}</td>
                    <td className="sutil">{mil(b.tamanho)} caracteres</td>
                    <td>
                      <form action={acaoExcluirItem}>
                        <input type="hidden" name="id" value={b.id} />
                        <button type="submit" className="botao secundario pequeno">
                          Excluir
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="duas">
          <Formulario action={acaoAdicionarFaq} enviar="Adicionar pergunta" limparAoSalvar mensagemOk="Pergunta adicionada.">
            <label>
              Pergunta frequente
              <input name="pergunta" required maxLength={300} placeholder="Qual o horário de atendimento?" />
            </label>
            <label>
              Resposta
              <textarea name="resposta" rows={3} required maxLength={10000} />
            </label>
          </Formulario>
          <Formulario action={acaoAdicionarPdf} enviar="Enviar PDF" limparAoSalvar mensagemOk="PDF lido e adicionado.">
            <label>
              PDF com texto (catálogo, tabela de preços), até 5 MB
              <input name="arquivo" type="file" accept="application/pdf" required />
            </label>
          </Formulario>
        </div>
      </section>
    </div>
  );
}
