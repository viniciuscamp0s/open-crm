"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { formatarData } from "@/lib/agenda";
import { formatarReais } from "@/lib/dinheiro";
import type { Coluna } from "@/server/crm/quadro";
import { acaoMoverNegocio } from "../actions";

// Kanban: arrasta com o mouse (HTML5) e, em cada cartão, um seletor "mover para" que funciona no toque e
// no teclado. A tela muda na hora (otimista) e volta atrás se o servidor recusar (ex.: campo obrigatório).

// Sem índice: o cartão vai para o fim da coluna.
type Movimento = { id: string; etapaId: string; indice?: number };

function aplicar(colunas: Coluna[], m: Movimento): Coluna[] {
  const cartao = colunas.flatMap((c) => c.cartoes).find((c) => c.id === m.id);
  if (!cartao) return colunas;
  return colunas.map((c) => {
    const sem = c.cartoes.filter((x) => x.id !== m.id);
    if (c.etapa.id !== m.etapaId)
      return { ...c, cartoes: sem, total: c.cartoes.length !== sem.length ? c.total - 1 : c.total };
    const i = m.indice ?? sem.length;
    const cartoes = [...sem.slice(0, i), cartao, ...sem.slice(i)];
    return { ...c, cartoes, total: c.cartoes.length !== sem.length ? c.total : c.total + 1 };
  });
}

export function Quadro({ colunas }: { colunas: Coluna[] }) {
  const [otimista, mover] = useOptimistic(colunas, aplicar);
  const [, iniciar] = useTransition();
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  function enviar(m: Movimento) {
    setErro(null);
    iniciar(async () => {
      mover(m);
      const r = await acaoMoverNegocio(m);
      if (r.erro)
        setErro(
          r.erro.code === "campos_obrigatorios"
            ? `${r.erro.message} (${r.erro.campos?.join(", ")})`
            : r.erro.message,
        );
    });
  }

  function indiceDoSoltar(evento: React.DragEvent<HTMLElement>, coluna: Coluna): number {
    const cartoes = [...evento.currentTarget.querySelectorAll<HTMLElement>("[data-cartao]")];
    const i = cartoes.findIndex(
      (el) => evento.clientY < el.getBoundingClientRect().top + el.offsetHeight / 2,
    );
    const fim = coluna.cartoes.filter((c) => c.id !== arrastando).length;
    return i === -1 ? fim : Math.min(i, fim);
  }

  return (
    <>
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      <div className="quadro">
        {otimista.map((coluna) => (
          <section
            key={coluna.etapa.id}
            className={`coluna ${alvo === coluna.etapa.id ? "alvo" : ""}`}
            aria-label={coluna.etapa.nome}
            onDragOver={(e) => {
              e.preventDefault();
              setAlvo(coluna.etapa.id);
            }}
            onDragLeave={() => setAlvo(null)}
            onDrop={(e) => {
              e.preventDefault();
              setAlvo(null);
              const id = e.dataTransfer.getData("text/plain");
              if (id) enviar({ id, etapaId: coluna.etapa.id, indice: indiceDoSoltar(e, coluna) });
            }}
          >
            <header>
              <span>
                <span className="etiqueta">
                  <span className="bolinha" style={{ background: coluna.etapa.cor }} />
                  {coluna.etapa.nome}
                </span>
              </span>
              <span className="sutil">
                {coluna.total} · {formatarReais(coluna.somaCentavos)}
              </span>
            </header>
            {coluna.cartoes.map((c) => (
              <article
                key={c.id}
                data-cartao
                className={`card ${arrastando === c.id ? "arrastando" : ""}`}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", c.id);
                  setArrastando(c.id);
                }}
                onDragEnd={() => setArrastando(null)}
              >
                <Link href={`/negocios/${c.id}`}>{c.titulo}</Link>
                <div className="linha">
                  <span>{c.contato_nome ?? c.empresa_nome ?? ""}</span>
                  <strong>{formatarReais(c.valor_centavos)}</strong>
                </div>
                <div className="linha">
                  <span>{c.responsavel_nome ?? "Sem responsável"}</span>
                  <span className={c.atrasado ? "etiqueta atraso" : ""} title="Dias nesta etapa">
                    {c.diasNaEtapa}d
                  </span>
                </div>
                {c.previsao_fechamento && (
                  <div className="linha">Previsão {formatarData(c.previsao_fechamento)}</div>
                )}
                <label className="sutil">
                  Mover para
                  <select
                    value={coluna.etapa.id}
                    onChange={(e) => enviar({ id: c.id, etapaId: e.target.value })}
                  >
                    {otimista.map((o) => (
                      <option key={o.etapa.id} value={o.etapa.id}>
                        {o.etapa.nome}
                      </option>
                    ))}
                  </select>
                </label>
              </article>
            ))}
            {coluna.total > coluna.cartoes.length && (
              <p className="sutil">
                + {coluna.total - coluna.cartoes.length} negócios (use a busca para achar)
              </p>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
