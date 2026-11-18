"use client";

import { useState } from "react";
import type { EstadoForm } from "@/app/_acoes";
import { Formulario } from "@/app/_componentes/Formulario";

// Editor de automação: quando <gatilho> e <condições>, faça <ações>. Mostra só os campos de cada tipo e
// manda tudo num campo "json"; quem valida de verdade é o servidor (lib/automacoes/regras.ts).

export type Opcao = { valor: string; rotulo: string };
export type OpcoesEditor = {
  gatilhos: Opcao[];
  campos: Opcao[];
  operadores: Opcao[];
  tiposDeAcao: Opcao[];
  etapas: Opcao[];
  membros: Opcao[];
  webhooks: Opcao[];
};
type Condicao = { campo: string; operador: string; valor: string };
type Acao = Record<string, string> & { tipo: string };
export type AutomacaoEditavel = {
  id?: string;
  nome: string;
  gatilho: string;
  diasParado: number | null;
  condicoes: Condicao[];
  acoes: Acao[];
};

const NOVA: AutomacaoEditavel = { nome: "", gatilho: "contato.criado", diasParado: null, condicoes: [], acoes: [{ tipo: "criar_tarefa" }] };

function Selecao({ valor, opcoes, mudar, rotulo }: { valor: string; opcoes: Opcao[]; mudar: (v: string) => void; rotulo: string }) {
  return (
    <label>
      {rotulo}
      <select value={valor} onChange={(e) => mudar(e.target.value)}>
        {opcoes.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.rotulo}
          </option>
        ))}
      </select>
    </label>
  );
}

function CamposDaAcao({ a, mudar, op }: { a: Acao; mudar: (k: string, v: string) => void; op: OpcoesEditor }) {
  const texto = (k: string, rotulo: string, extra: Record<string, unknown> = {}) => (
    <label>
      {rotulo}
      <input value={a[k] ?? ""} onChange={(e) => mudar(k, e.target.value)} {...extra} />
    </label>
  );
  switch (a.tipo) {
    case "mover_etapa":
      return <Selecao rotulo="Etapa" valor={a.etapaId ?? ""} opcoes={[{ valor: "", rotulo: "—" }, ...op.etapas]} mudar={(v) => mudar("etapaId", v)} />;
    case "criar_tarefa":
      return (
        <>
          {texto("titulo", "Título da tarefa", { maxLength: 200 })}
          {texto("prazoDias", "Prazo (dias)", { type: "number", min: 0, max: 365, placeholder: "0 = hoje" })}
          <Selecao
            rotulo="Responsável"
            valor={a.responsavel ?? "do_negocio"}
            opcoes={[{ valor: "do_negocio", rotulo: "O responsável do negócio" }, { valor: "ninguem", rotulo: "Ninguém" }, ...op.membros]}
            mudar={(v) => mudar("responsavel", v)}
          />
        </>
      );
    case "atribuir":
      return <Selecao rotulo="Pessoa" valor={a.userId ?? ""} opcoes={[{ valor: "", rotulo: "—" }, ...op.membros]} mudar={(v) => mudar("userId", v)} />;
    case "etiquetar":
      return texto("etiqueta", "Etiqueta", { maxLength: 40 });
    case "enviar_whatsapp":
      return (
        <label>
          Mensagem (use {"{nome}"} para o primeiro nome; sai só de seg a sex 08h às 18h e sáb 09h às 12h)
          <textarea rows={3} maxLength={1000} value={a.texto ?? ""} onChange={(e) => mudar("texto", e.target.value)} />
        </label>
      );
    case "chamar_webhook":
      return op.webhooks.length ? (
        <Selecao rotulo="Webhook" valor={a.webhookId ?? ""} opcoes={[{ valor: "", rotulo: "—" }, ...op.webhooks]} mudar={(v) => mudar("webhookId", v)} />
      ) : (
        <p className="sutil">Cadastre um webhook em Integrações antes.</p>
      );
    default:
      return null;
  }
}

export function EditorAutomacao({
  action,
  opcoes,
  inicial,
}: {
  action: (e: EstadoForm, d: FormData) => Promise<EstadoForm>;
  opcoes: OpcoesEditor;
  inicial?: AutomacaoEditavel;
}) {
  const [a, setA] = useState<AutomacaoEditavel>(inicial ?? NOVA);
  const json = JSON.stringify({
    ...a,
    diasParado: a.gatilho === "negocio.parado" ? a.diasParado : null,
    acoes: a.acoes.map((x) => (x.tipo === "criar_tarefa" ? { ...x, prazoDias: Number(x.prazoDias || 0) } : x)),
  });
  const mudarCond = (i: number, k: keyof Condicao, v: string) =>
    setA({ ...a, condicoes: a.condicoes.map((c, j) => (j === i ? { ...c, [k]: v } : c)) });
  const mudarAcao = (i: number, k: string, v: string) =>
    setA({ ...a, acoes: a.acoes.map((x, j) => (j === i ? (k === "tipo" ? { tipo: v } : { ...x, [k]: v }) : x)) });

  return (
    <Formulario action={action} mensagemOk={a.id ? "Automação salva." : "Automação criada (desligada). Revise e ligue."}>
      <input type="hidden" name="json" value={json} />
      <div className="linha-form">
        <label>
          Nome
          <input name="nome" value={a.nome} maxLength={120} onChange={(e) => setA({ ...a, nome: e.target.value })} required />
        </label>
        <Selecao rotulo="Quando" valor={a.gatilho} opcoes={opcoes.gatilhos} mudar={(v) => setA({ ...a, gatilho: v })} />
        {a.gatilho === "negocio.parado" && (
          <label>
            Parado há quantos dias
            <input
              name="diasParado"
              type="number"
              min={1}
              max={365}
              value={a.diasParado ?? ""}
              onChange={(e) => setA({ ...a, diasParado: e.target.value ? Number(e.target.value) : null })}
            />
          </label>
        )}
      </div>
      <h3>Condições (todas precisam valer)</h3>
      {a.condicoes.map((c, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: linhas posicionais do editor, sem id próprio
        <div key={i} className="linha-form">
          <Selecao rotulo="Campo" valor={c.campo} opcoes={opcoes.campos} mudar={(v) => mudarCond(i, "campo", v)} />
          <Selecao rotulo="Regra" valor={c.operador} opcoes={opcoes.operadores} mudar={(v) => mudarCond(i, "operador", v)} />
          {c.campo === "etapa" ? (
            <Selecao rotulo="Valor" valor={c.valor} opcoes={[{ valor: "", rotulo: "—" }, ...opcoes.etapas]} mudar={(v) => mudarCond(i, "valor", v)} />
          ) : c.campo === "responsavel" ? (
            <Selecao rotulo="Valor" valor={c.valor} opcoes={[{ valor: "", rotulo: "—" }, ...opcoes.membros]} mudar={(v) => mudarCond(i, "valor", v)} />
          ) : (
            <label>
              Valor
              <input value={c.valor} maxLength={200} onChange={(e) => mudarCond(i, "valor", e.target.value)} />
            </label>
          )}
          <button type="button" className="botao secundario" onClick={() => setA({ ...a, condicoes: a.condicoes.filter((_, j) => j !== i) })}>
            Tirar
          </button>
        </div>
      ))}
      {a.condicoes.length < 5 && (
        <button
          type="button"
          className="botao secundario"
          onClick={() => setA({ ...a, condicoes: [...a.condicoes, { campo: "origem", operador: "igual", valor: "" }] })}
        >
          + Condição
        </button>
      )}
      <h3>Ações (em ordem)</h3>
      {a.acoes.map((x, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: linhas posicionais do editor, sem id próprio
        <div key={i} className="linha-form">
          <Selecao rotulo="Ação" valor={x.tipo} opcoes={opcoes.tiposDeAcao} mudar={(v) => mudarAcao(i, "tipo", v)} />
          <CamposDaAcao a={x} op={opcoes} mudar={(k, v) => mudarAcao(i, k, v)} />
          {a.acoes.length > 1 && (
            <button type="button" className="botao secundario" onClick={() => setA({ ...a, acoes: a.acoes.filter((_, j) => j !== i) })}>
              Tirar
            </button>
          )}
        </div>
      ))}
      {a.acoes.length < 5 && (
        <button type="button" className="botao secundario" onClick={() => setA({ ...a, acoes: [...a.acoes, { tipo: "criar_tarefa" }] })}>
          + Ação
        </button>
      )}
    </Formulario>
  );
}
