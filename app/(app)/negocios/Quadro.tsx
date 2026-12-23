"use client";

import { useRouter } from "next/navigation";
import { type DragEvent, useCallback, useEffect, useRef, useState } from "react";
import { IconeAnterior, IconeProximo } from "@/app/_componentes/Icones";
import { formatarReais } from "@/lib/dinheiro";
import { juntarPaginas, type Movimento, moverNaTela } from "@/lib/quadro/colunas";
import type { FiltrosDoQuadro } from "@/lib/quadro/filtros";
import type { Coluna } from "@/server/crm/quadro";
import { acaoCarregarMaisCartoes, acaoMoverNegocio } from "./actions";
import { CartaoDoQuadro } from "./CartaoDoQuadro";
import { Etiquetas } from "./Etiquetas";

// Kanban. Quem rola é a caixa .quadro, nos dois sentidos; dentro dela, .trilho estica todas as colunas até a
// mais comprida, então o cartão do fundo de uma coluna longa pode ser solto direto na vizinha curta.
// Arrasta com o mouse; no toque e no teclado, o seletor de etapa do cartão faz o mesmo.

const BORDA_DE_ROLAGEM = 70;

type Props = { colunas: Coluna[]; filtros: FiltrosDoQuadro; etiquetas: string[]; fuso: string };

export function Quadro({ colunas: doServidor, filtros, etiquetas, fuso }: Props) {
  const router = useRouter();
  const caixa = useRef<HTMLDivElement>(null);
  const [recebidas, setRecebidas] = useState(doServidor);
  const [colunas, setColunas] = useState(doServidor);
  const [movendo, setMovendo] = useState(0);
  const [descartarPaginas, setDescartarPaginas] = useState(false);
  const [carregando, setCarregando] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<string | null>(null);
  const [etiquetando, setEtiquetando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pontas, setPontas] = useState({ inicio: true, fim: true });

  // Dado novo do servidor. No meio de um movimento ele é velho: espera o fim, que pede outro.
  if (doServidor !== recebidas && movendo === 0) {
    setRecebidas(doServidor);
    setColunas(descartarPaginas ? doServidor : juntarPaginas(doServidor, colunas));
    setDescartarPaginas(false);
  }

  const conferirPontas = useCallback(() => {
    const el = caixa.current;
    if (!el) return;
    const inicio = el.scrollLeft < 4;
    const fim = el.scrollLeft + el.clientWidth > el.scrollWidth - 4;
    setPontas((p) => (p.inicio === inicio && p.fim === fim ? p : { inicio, fim }));
  }, []);
  useEffect(() => {
    conferirPontas();
    const observador = new ResizeObserver(conferirPontas);
    if (caixa.current) observador.observe(caixa.current);
    return () => observador.disconnect();
  }, [conferirPontas]);

  function rolar(sentido: 1 | -1) {
    const el = caixa.current;
    const coluna = el?.querySelector<HTMLElement>(".coluna");
    const calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (el && coluna)
      el.scrollBy({ left: sentido * (coluna.offsetWidth + 12), behavior: calmo ? "auto" : "smooth" });
  }

  async function mover(m: Movimento) {
    setErro(null);
    setColunas((atuais) => moverNaTela(atuais, m));
    setMovendo((n) => n + 1);
    let falhou: string | null = null;
    try {
      const r = await acaoMoverNegocio(m);
      if (r.erro) {
        const campos = r.erro.code === "campos_obrigatorios" ? ` (${r.erro.campos?.join(", ")})` : "";
        falhou = r.erro.message + campos;
      }
    } catch {
      falhou = "Sem conexão: o cartão pode não ter mudado de lugar. O quadro mostra o que está salvo.";
    }
    if (falhou) {
      setErro(falhou);
      setDescartarPaginas(true);
    }
    setMovendo((n) => n - 1);
    router.refresh();
  }

  function soltar(e: DragEvent<HTMLElement>, etapaId: string) {
    e.preventDefault();
    setAlvo(null);
    const id = e.dataTransfer.getData("text/plain");
    if (!id || id !== arrastando) return;
    const outros = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-cartao]")].filter(
      (el) => el.dataset.cartao !== id,
    );
    const acima = outros.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.top + r.height / 2 < e.clientY;
    });

    void mover({ id, etapaId, depoisDe: acima.at(-1)?.dataset.cartao ?? null });
  }

  function rolarNaBorda(e: DragEvent<HTMLElement>) {
    const el = caixa.current;
    if (!el || !arrastando) return;
    const r = el.getBoundingClientRect();
    const passo = (inicio: number, fim: number, ponto: number) =>
      ponto < inicio + BORDA_DE_ROLAGEM ? -14 : ponto > fim - BORDA_DE_ROLAGEM ? 14 : 0;
    el.scrollBy(passo(r.left, r.right, e.clientX), passo(r.top, r.bottom, e.clientY));
  }

  async function carregarMais(coluna: Coluna) {
    if (!coluna.proximo || carregando) return;
    setCarregando(coluna.etapa.id);
    setErro(null);
    try {
      const r = await acaoCarregarMaisCartoes({ etapaId: coluna.etapa.id, cursor: coluna.proximo, filtros });
      if (!r.ok) return setErro(r.error.message);
      setColunas((atuais) => {
        const naTela = new Set(atuais.flatMap((c) => c.cartoes.map((x) => x.id)));
        return atuais.map((c) =>
          c.etapa.id === coluna.etapa.id
            ? {
                ...c,
                cartoes: [...c.cartoes, ...r.data.cartoes.filter((x) => !naTela.has(x.id))],
                proximo: r.data.proximo,
              }
            : c,
        );
      });
    } catch {
      setErro("Sem conexão: não deu para carregar mais cartões.");
    } finally {
      setCarregando(null);
    }
  }

  function trocarEtiquetas(contatoId: string, novas: string[]) {
    setColunas((atuais) =>
      atuais.map((c) => ({
        ...c,
        cartoes: c.cartoes.map((x) => (x.contatoId === contatoId ? { ...x, etiquetas: novas } : x)),
      })),
    );
    router.refresh();
  }

  const etapas = colunas.map((c) => c.etapa);
  const emEdicao = colunas.flatMap((c) => c.cartoes).find((c) => c.id === etiquetando);
  return (
    <>
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      {!(pontas.inicio && pontas.fim) && (
        <div className="quadro-setas">
          <button
            type="button"
            className="botao-icone"
            aria-label="Etapa anterior"
            disabled={pontas.inicio}
            onClick={() => rolar(-1)}
          >
            <IconeAnterior />
          </button>
          <button
            type="button"
            className="botao-icone"
            aria-label="Próxima etapa"
            disabled={pontas.fim}
            onClick={() => rolar(1)}
          >
            <IconeProximo />
          </button>
        </div>
      )}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a caixa só rola durante o arrasto */}
      <div
        ref={caixa}
        className="quadro"
        data-arrastando={arrastando ? "true" : undefined}
        onScroll={conferirPontas}
        onDragOver={rolarNaBorda}
      >
        <div className="trilho">
          {colunas.map((coluna) => (
            <section
              key={coluna.etapa.id}
              className={`coluna ${alvo === coluna.etapa.id ? "alvo" : ""}`}
              aria-label={`${coluna.etapa.nome}, ${coluna.total} negócios`}
              onDragOver={(e) => {
                if (!arrastando) return;
                e.preventDefault();
                if (alvo !== coluna.etapa.id) setAlvo(coluna.etapa.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setAlvo(null);
              }}
              onDrop={(e) => soltar(e, coluna.etapa.id)}
            >
              <header style={{ borderBottomColor: coluna.etapa.cor }}>
                <span className="coluna-nome">{coluna.etapa.nome}</span>
                <span className="sutil">
                  {coluna.total} · <span className="valor-inteiro">{formatarReais(coluna.somaCentavos)}</span>
                </span>
              </header>
              {coluna.cartoes.map((c) => (
                <CartaoDoQuadro
                  key={c.id}
                  cartao={c}
                  etapaId={coluna.etapa.id}
                  etapas={etapas}
                  fuso={fuso}
                  arrastando={arrastando === c.id}
                  aoArrastar={setArrastando}
                  aoMover={(destino) => void mover({ id: c.id, etapaId: destino, depoisDe: null })}
                  aoEtiquetar={() => setEtiquetando(c.id)}
                />
              ))}
              {coluna.total === 0 && <p className="sutil">Ninguém nesta etapa.</p>}
              {coluna.proximo && (
                <button
                  type="button"
                  className="botao secundario"
                  disabled={carregando !== null}
                  onClick={() => carregarMais(coluna)}
                >
                  {carregando === coluna.etapa.id
                    ? "Carregando…"
                    : `Carregar mais (${Math.max(coluna.total - coluna.cartoes.length, 1)})`}
                </button>
              )}
            </section>
          ))}
        </div>
      </div>
      {emEdicao?.contatoId && (
        <Etiquetas
          key={emEdicao.id}
          contatoId={emEdicao.contatoId}
          nome={emEdicao.contato_nome ?? emEdicao.titulo}
          atuais={emEdicao.etiquetas}
          existentes={etiquetas}
          aoSalvar={trocarEtiquetas}
          aoFechar={() => setEtiquetando(null)}
        />
      )}
    </>
  );
}
