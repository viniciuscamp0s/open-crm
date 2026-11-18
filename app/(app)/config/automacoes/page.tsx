import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { exigir } from "@/app/_dados";
import { FUSO_PADRAO, formatarDataHora } from "@/lib/agenda";
import { GATILHOS, ROTULO_DO_EVENTO } from "@/lib/automacoes/eventos";
import {
  CAMPOS_DE_CONDICAO,
  OPERADORES,
  ROTULO_DA_ACAO,
  ROTULO_DO_CAMPO,
  ROTULO_DO_OPERADOR,
  type TipoAcao,
} from "@/lib/automacoes/regras";
import { pode } from "@/lib/papeis";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarAutomacoes } from "@/server/automacoes/config";
import { listarFunis } from "@/server/crm/funis";
import { listarMembros } from "@/server/espacos";
import { listarWebhooks } from "@/server/webhooks/config";
import { acaoExcluirAutomacao, acaoLigarAutomacao, acaoSalvarAutomacao } from "./actions";
import { type AutomacaoEditavel, EditorAutomacao, type OpcoesEditor } from "./Editor";

export const metadata: Metadata = { title: "Automações" };

const ROTULO_STATUS: Record<string, string> = {
  ok: "ok",
  parcial: "em parte",
  falhou: "falhou",
  bloqueada: "barrada (laço)",
  rodando: "rodando",
  ignorada: "ignorada",
};

export default async function PaginaAutomacoes() {
  const { ctx } = await sessaoAtual();
  if (!pode(ctx.papel, "configurar")) redirect("/painel");
  const { automacoes, execucoes } = exigir(await listarAutomacoes(ctx));
  const funis = exigir(await listarFunis(ctx));
  const membros = exigir(await listarMembros(ctx));
  const webhooks = exigir(await listarWebhooks(ctx));
  const fuso = process.env.OPEN_CRM_FUSO || FUSO_PADRAO;
  const opcoes: OpcoesEditor = {
    gatilhos: GATILHOS.map((g) => ({ valor: g, rotulo: ROTULO_DO_EVENTO[g] })),
    campos: CAMPOS_DE_CONDICAO.map((c) => ({ valor: c, rotulo: ROTULO_DO_CAMPO[c] })),
    operadores: OPERADORES.map((o) => ({ valor: o, rotulo: ROTULO_DO_OPERADOR[o] })),
    tiposDeAcao: (Object.keys(ROTULO_DA_ACAO) as TipoAcao[]).map((t) => ({ valor: t, rotulo: ROTULO_DA_ACAO[t] })),
    etapas: funis.flatMap((f) => f.etapas.map((e) => ({ valor: e.id, rotulo: `${f.nome} › ${e.nome}` }))),
    membros: membros.map((m) => ({ valor: m.user_id, rotulo: m.nome })),
    webhooks: webhooks.map((w) => ({ valor: w.id, rotulo: w.nome })),
  };
  const nomeDe = new Map(automacoes.map((a) => [a.id, a.nome]));

  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>Automações</h1>
        <div className="botoes">
          <Link className="botao secundario" href="/config/integracoes">
            Integrações
          </Link>
        </div>
      </div>
      <p className="sutil">
        Quando algo acontece no CRM, a automação confere as condições e faz as ações. Toda automação nasce desligada.
        Uma automação que dispara outra, que dispara a primeira de novo, é barrada sozinha (trava contra laço), e o
        motivo aparece no histórico abaixo.
      </p>

      {automacoes.map((a) => (
        <section key={a.id} className="cartao pilha">
          <div className="cabecalho">
            <h2>
              {a.nome} <span className="etiqueta">{a.ativo ? "ligada" : "desligada"}</span>
            </h2>
            <div className="botoes">
              <form action={acaoLigarAutomacao}>
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="ativo" value={a.ativo ? "0" : "1"} />
                <button type="submit" className={a.ativo ? "botao secundario" : "botao"}>
                  {a.ativo ? "Desligar" : "Ligar"}
                </button>
              </form>
              <form action={acaoExcluirAutomacao}>
                <input type="hidden" name="id" value={a.id} />
                <button type="submit" className="botao secundario">
                  Excluir
                </button>
              </form>
            </div>
          </div>
          <p className="sutil">
            Quando: {ROTULO_DO_EVENTO[a.gatilho as keyof typeof ROTULO_DO_EVENTO] ?? a.gatilho}
            {a.dias_parado ? ` (${a.dias_parado} dias)` : ""} · rodou {a.execucoes} vez(es)
            {a.ultima_execucao_em ? `, a última em ${formatarDataHora(a.ultima_execucao_em, fuso)}` : ""}
          </p>
          <details>
            <summary>Editar</summary>
            <EditorAutomacao
              action={acaoSalvarAutomacao}
              opcoes={opcoes}
              inicial={{
                id: a.id,
                nome: a.nome,
                gatilho: a.gatilho,
                diasParado: a.dias_parado,
                condicoes: a.condicoes as AutomacaoEditavel["condicoes"],
                acoes: (a.acoes as AutomacaoEditavel["acoes"]).map((x) =>
                  Object.fromEntries(Object.entries(x).map(([k, v]) => [k, String(v)])) as AutomacaoEditavel["acoes"][number],
                ),
              }}
            />
          </details>
        </section>
      ))}

      <section className="cartao pilha">
        <h2>Nova automação</h2>
        <EditorAutomacao action={acaoSalvarAutomacao} opcoes={opcoes} />
      </section>

      <section className="cartao">
        <h2>Últimas execuções</h2>
        {execucoes.length === 0 ? (
          <p className="sutil">Nenhuma ainda.</p>
        ) : (
          <div className="tabela-rolagem">
            <table>
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Automação</th>
                  <th>Resultado</th>
                  <th>Detalhe</th>
                </tr>
              </thead>
              <tbody>
                {execucoes.map((e) => (
                  <tr key={e.id}>
                    <td>{formatarDataHora(e.criado_em, fuso)}</td>
                    <td>{nomeDe.get(e.automacao_id) ?? "—"}</td>
                    <td>{ROTULO_STATUS[e.status] ?? e.status}</td>
                    <td>{e.detalhe ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
