"use client";

import { useState } from "react";
import { IconeFechar, IconeFiltros } from "@/app/_componentes/Icones";
import { useBuscaNaUrl } from "@/app/_componentes/useBuscaNaUrl";
import { lerFiltros, quantosFiltros, type Situacao } from "@/lib/quadro/filtros";

// Filtros do Kanban, somados entre si e guardados no endereço. O quadro, os totais e a saúde usam os mesmos.

type Opcao = { id: string; nome: string };
type Props = {
  membros: Opcao[];
  etiquetas: string[];
  origens: string[];
  total: number;
};

const PARAMETROS = ["busca", "responsavel", "etiqueta", "origem", "atendimento", "situacao", "periodo"];
const SITUACOES: Record<Situacao, string> = {
  parados: "Parados",
  nao_lidas: "Não lidas",
  esperando: "Esperando a equipe",
};
const ATENDIMENTO = { ia: "Com a IA", equipe: "Com a equipe", sem_conversa: "Sem conversa" };

type SeletorProps = {
  rotulo: string;
  vazio: string;
  valor: string;
  opcoes: [string, string][];
  aoMudar: (v: string) => void;
};

function Seletor({ rotulo, vazio, valor, opcoes, aoMudar }: SeletorProps) {
  return (
    <label>
      {rotulo}
      <select
        value={valor}
        onChange={(e) => {
          e.currentTarget.blur();
          aoMudar(e.target.value);
        }}
      >
        <option value="">{vazio}</option>
        {opcoes.map(([v, nome]) => (
          <option key={v} value={v}>
            {nome}
          </option>
        ))}
      </select>
    </label>
  );
}

type MarcarProps = {
  titulo: string;
  opcoes: [string, string][];
  marcadas: string[];
  aoAlternar: (valor: string) => void;
};

function Marcar({ titulo, opcoes, marcadas, aoAlternar }: MarcarProps) {
  return (
    <fieldset>
      <legend>{titulo}</legend>
      <div className="opcoes-etiqueta">
        {opcoes.length === 0 && <span className="sutil">Nenhuma ainda</span>}
        {opcoes.map(([v, nome]) => (
          <label className="marcar" key={v}>
            <input type="checkbox" checked={marcadas.includes(v)} onChange={() => aoAlternar(v)} />
            {nome}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Filtros({ membros, etiquetas, origens, total }: Props) {
  const { campo, definir, alternar, limpar, pendente, parametros } = useBuscaNaUrl();
  const doEndereco = PARAMETROS.map((nome) => {
    const valores = parametros.getAll(nome);
    return [nome, valores.length > 1 ? valores : valores[0]] as const;
  });
  const f = lerFiltros(Object.fromEntries(doEndereco));
  const [abertos, setAbertos] = useState(false);
  const quantos = quantosFiltros({ ...f, busca: "" });
  const responsavel =
    f.responsavel === "sem" ? "Sem responsável" : membros.find((m) => m.id === f.responsavel)?.nome;

  const pilulas: [string, () => void][] = [];
  if (f.busca) pilulas.push([`Busca: ${f.busca}`, () => limpar(["busca"])]);
  if (f.responsavel) pilulas.push([responsavel ?? "Responsável que saiu", () => definir("responsavel", [])]);
  if (f.origem) pilulas.push([`Origem: ${f.origem}`, () => definir("origem", [])]);
  if (f.atendimento) pilulas.push([ATENDIMENTO[f.atendimento], () => definir("atendimento", [])]);
  if (f.periodo) pilulas.push([`Criados em ${f.periodo} dias`, () => definir("periodo", [])]);
  for (const s of f.situacoes) pilulas.push([SITUACOES[s], () => alternar("situacao", s)]);
  for (const e of f.etiquetas) pilulas.push([`Etiqueta: ${e}`, () => alternar("etiqueta", e)]);

  return (
    <section className="filtros" aria-label="Filtros do quadro" aria-busy={pendente}>
      <div className="filtros-linha">
        <input {...campo} aria-label="Buscar lead" placeholder="Buscar por nome, telefone ou mensagem" />
        <button
          type="button"
          className="botao secundario"
          aria-expanded={abertos}
          onClick={() => setAbertos(!abertos)}
        >
          <IconeFiltros /> Filtros {quantos > 0 && <span className="contador">{quantos}</span>}
        </button>
      </div>
      {abertos && (
        <div className="filtros-campos">
          <Seletor
            rotulo="Responsável"
            vazio="Todos"
            valor={f.responsavel ?? ""}
            opcoes={[["sem", "Sem responsável"], ...membros.map((m): [string, string] => [m.id, m.nome])]}
            aoMudar={(v) => definir("responsavel", [v])}
          />
          <Seletor
            rotulo="Origem"
            vazio="Todas"
            valor={f.origem ?? ""}
            opcoes={origens.map((o) => [o, o])}
            aoMudar={(v) => definir("origem", [v])}
          />
          <Seletor
            rotulo="Atendimento"
            vazio="Todos"
            valor={f.atendimento ?? ""}
            opcoes={Object.entries(ATENDIMENTO)}
            aoMudar={(v) => definir("atendimento", [v])}
          />
          <Seletor
            rotulo="Criados em"
            vazio="Qualquer data"
            valor={f.periodo ? String(f.periodo) : ""}
            opcoes={[7, 30, 90].map((d) => [String(d), `Últimos ${d} dias`])}
            aoMudar={(v) => definir("periodo", [v])}
          />
          <Marcar
            titulo="Situação"
            opcoes={Object.entries(SITUACOES)}
            marcadas={f.situacoes}
            aoAlternar={(v) => alternar("situacao", v)}
          />
          <Marcar
            titulo="Etiquetas"
            opcoes={etiquetas.map((e) => [e, e])}
            marcadas={f.etiquetas}
            aoAlternar={(v) => alternar("etiqueta", v)}
          />
        </div>
      )}
      <div className="filtros-resumo">
        <span className="sutil" role="status">
          {pendente
            ? "Buscando…"
            : total === 0 && pilulas.length > 0
              ? "Nenhum lead com estes filtros"
              : `${total} em aberto`}
        </span>
        {pilulas.map(([rotulo, tirar]) => (
          <button
            type="button"
            className="pilula"
            key={rotulo}
            aria-label={`Tirar ${rotulo}`}
            onClick={tirar}
          >
            {rotulo} <IconeFechar width="14" height="14" />
          </button>
        ))}
        {pilulas.length > 0 && (
          <button type="button" className="pilula limpar" onClick={() => limpar(PARAMETROS)}>
            Limpar
          </button>
        )}
      </div>
    </section>
  );
}
