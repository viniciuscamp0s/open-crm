"use client";

import Link from "next/link";
import { useState } from "react";
import { useBuscaNaUrl } from "@/app/_componentes/useBuscaNaUrl";
import { horaCurta } from "@/lib/quadro/tempo";
import { formatarTelefone } from "@/lib/telefone";
import type { CursorDaCaixa, FiltroDaCaixa, ItemDaCaixa } from "@/server/whatsapp/conversas";
import { acaoListarConversas } from "./actions";

// Lista da caixa de entrada: busca enquanto digita, filtros somados no endereço e páginas de 40.

const FILTROS: [FiltroDaCaixa, string][] = [
  ["todas", "Todas"],
  ["nao_lidas", "Não lidas"],
  ["esperando", "Esperando a equipe"],
  ["equipe", "Com a equipe"],
  ["ia", "Com a IA"],
];

type Pagina = { itens: ItemDaCaixa[]; proximo: CursorDaCaixa | null };
type Pedido = { busca: string; filtro: FiltroDaCaixa; etapaId: string | null; etiqueta: string | null };
type Props = {
  pagina: Pagina;
  pedido: Pedido;
  etapas: { id: string; nome: string }[];
  etiquetas: string[];
  fuso: string;
};

/** Página nova do servidor + o que já estava carregado depois dela, sem repetir. */
function juntar(nova: Pagina, naTela: Pagina): Pagina {
  if (!nova.proximo || naTela.itens.length <= nova.itens.length) return nova;
  const ids = new Set(nova.itens.map((i) => i.id));
  const corte = nova.itens.at(-1)?.ultimaMensagemEm?.getTime() ?? 0;
  const resto = naTela.itens.filter((i) => !ids.has(i.id) && (i.ultimaMensagemEm?.getTime() ?? 0) <= corte);
  return resto.length ? { itens: [...nova.itens, ...resto], proximo: naTela.proximo } : nova;
}

function Linha({ c, fuso }: { c: ItemDaCaixa; fuso: string }) {
  return (
    <Link prefetch={false} href={`/conversas/${c.id}`} className="item">
      <strong>{c.nome}</strong>
      <span className="sutil">
        {c.naoLidas > 0 && <span className="contador">{c.naoLidas}</span>}{" "}
        {c.ultimaMensagemEm && (
          <span suppressHydrationWarning>{horaCurta(c.ultimaMensagemEm, new Date(), fuso)}</span>
        )}
      </span>
      <span className="previa">
        {c.deQuem === "nos" && c.previa ? "Você: " : ""}
        {c.previa ?? ""}
      </span>
      <span className="selos">
        {c.telefone && <span className="sutil">{formatarTelefone(c.telefone)}</span>}
        {c.negocio && (
          <span className="etiqueta">
            <span className="bolinha" style={{ background: c.negocio.cor }} />
            {c.negocio.etapa}
          </span>
        )}
        {c.esperando && <span className="etiqueta atraso">Esperando resposta</span>}
        {c.humano && <span className="etiqueta">Com a equipe</span>}
        {c.pausado && <span className="etiqueta">SDR pausado</span>}
        {c.saiu && <span className="etiqueta perdido">Pediu para sair</span>}
        {c.etiquetas.map((e) => (
          <span className="etiqueta marcada" key={e}>
            {e}
          </span>
        ))}
      </span>
    </Link>
  );
}

export function ListaDeConversas({ pagina, pedido, etapas, etiquetas, fuso }: Props) {
  const { campo, definir, limpar, pendente, parametros } = useBuscaNaUrl();
  const chave = JSON.stringify(pedido);
  const [recebida, setRecebida] = useState({ pagina, chave });
  const [atual, setAtual] = useState(pagina);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  if (recebida.pagina !== pagina) {
    setRecebida({ pagina, chave });
    setAtual(recebida.chave === chave ? juntar(pagina, atual) : pagina);
  }

  async function carregarMais() {
    if (!atual.proximo || carregando) return;
    setCarregando(true);
    setErro(null);
    try {
      const r = await acaoListarConversas({ ...pedido, cursor: atual.proximo });
      if (!r.ok) return setErro(r.error.message);
      setAtual((a) => {
        const ids = new Set(a.itens.map((i) => i.id));
        return {
          itens: [...a.itens, ...r.data.itens.filter((i) => !ids.has(i.id))],
          proximo: r.data.proximo,
        };
      });
    } catch {
      setErro("Sem conexão: não deu para carregar mais conversas.");
    } finally {
      setCarregando(false);
    }
  }

  const filtrada = Boolean(pedido.busca || pedido.filtro !== "todas" || pedido.etapaId || pedido.etiqueta);
  return (
    <>
      <section className="filtros" aria-label="Filtros das conversas" aria-busy={pendente}>
        <div className="filtros-linha">
          <input
            {...campo}
            aria-label="Buscar conversa"
            placeholder="Buscar por nome, telefone ou mensagem"
          />
        </div>
        <div className="filtros-campos">
          <label>
            Mostrar
            <select
              value={parametros.get("filtro") ?? "todas"}
              onChange={(e) => definir("filtro", [e.target.value === "todas" ? "" : e.target.value])}
            >
              {FILTROS.map(([v, nome]) => (
                <option key={v} value={v}>
                  {nome}
                </option>
              ))}
            </select>
          </label>
          <label>
            Etapa do negócio
            <select
              value={parametros.get("etapa") ?? ""}
              onChange={(e) => definir("etapa", [e.target.value])}
            >
              <option value="">Todas</option>
              {etapas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
          </label>
          <label>
            Etiqueta
            <select
              value={parametros.get("etiqueta") ?? ""}
              onChange={(e) => definir("etiqueta", [e.target.value])}
            >
              <option value="">Todas</option>
              {etiquetas.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
          </label>
        </div>
        {(pendente || filtrada) && (
          <div className="filtros-resumo">
            <span className="sutil" role="status">
              {pendente ? "Buscando…" : `${atual.itens.length}${atual.proximo ? "+" : ""} encontradas`}
            </span>
            {filtrada && (
              <button
                type="button"
                className="pilula limpar"
                onClick={() => limpar(["busca", "filtro", "etapa", "etiqueta"])}
              >
                Limpar
              </button>
            )}
          </div>
        )}
      </section>
      {atual.itens.length === 0 ? (
        <p className="vazio">
          {filtrada
            ? "Nenhuma conversa encontrada."
            : "Nenhuma conversa ainda. Quando alguém escrever no WhatsApp conectado, ela aparece aqui."}
        </p>
      ) : (
        <div className="caixa">
          {atual.itens.map((c) => (
            <Linha key={c.id} c={c} fuso={fuso} />
          ))}
        </div>
      )}
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      {atual.proximo && (
        <button type="button" className="botao secundario" disabled={carregando} onClick={carregarMais}>
          {carregando ? "Carregando…" : "Carregar mais conversas"}
        </button>
      )}
    </>
  );
}
