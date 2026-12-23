"use client";

import Link from "next/link";
import { useRef } from "react";
import { IconeChat, IconeEtiqueta, IconeFunil } from "@/app/_componentes/Icones";
import { formatarData } from "@/lib/agenda";
import { formatarReais } from "@/lib/dinheiro";
import { horaCurta, iniciais } from "@/lib/quadro/tempo";
import { formatarTelefone } from "@/lib/telefone";
import type { Cartao } from "@/server/crm/quadro";
import type { Etapa } from "@/server/db/tipos";
import { abrirChat } from "./ChatLateral";

// A miniatura do lead: quem é, o que falou por último, quem está atendendo e três atalhos (conversa, etapa,
// etiqueta). Arrasta pelo corpo; tocar num botão nunca começa o arrasto.

const ETIQUETAS_NA_FRENTE = 3;

type Props = {
  cartao: Cartao;
  etapaId: string;
  etapas: Etapa[];
  fuso: string;
  arrastando: boolean;
  aoArrastar: (id: string | null) => void;
  aoMover: (etapaId: string) => void;
  aoEtiquetar: () => void;
};

export function CartaoDoQuadro({
  cartao: c,
  etapaId,
  etapas,
  fuso,
  arrastando,
  aoArrastar,
  aoMover,
  aoEtiquetar,
}: Props) {
  const noControle = useRef(false);
  const nome = c.contato_nome ?? c.titulo;
  const abaixo = [c.contato_nome ? c.titulo : null, c.empresa_nome].filter(Boolean).join(" · ");
  const v = c.conversa;
  return (
    <article
      data-cartao={c.id}
      className={`card ${arrastando ? "arrastando" : ""} ${v?.esperando ? "esperando" : ""}`}
      draggable
      onPointerDownCapture={(e) => {
        noControle.current = e.target instanceof Element && !!e.target.closest("button, select");
      }}
      onDragStart={(e) => {
        if (noControle.current) return e.preventDefault();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", c.id);
        aoArrastar(c.id);
      }}
      onDragEnd={() => aoArrastar(null)}
    >
      <div className="card-topo">
        <span className="iniciais" aria-hidden="true">
          {iniciais(nome)}
        </span>
        <Link prefetch={false} draggable={false} href={`/negocios/${c.id}`} className="card-quem">
          <span className="card-nome">{nome}</span>
          {abaixo && <span className="card-sub">{abaixo}</span>}
        </Link>
      </div>
      {c.telefone && <span className="card-fone">{formatarTelefone(c.telefone)}</span>}
      {v?.previa && (
        <p className="card-previa">
          {v.deQuem === "nos" && <b>Você: </b>}
          {v.previa}
        </p>
      )}
      <div className="selos">
        {v?.esperando && <span className="etiqueta atraso">Esperando resposta</span>}
        {v && !v.esperando && (
          <span className="etiqueta">{v.atendimento === "ia" ? "Com a IA" : "Com a equipe"}</span>
        )}
        <span className={`etiqueta ${c.atrasado ? "atraso" : ""}`} title="Dias nesta etapa">
          {c.atrasado ? `Parado há ${c.diasNaEtapa}d` : `${c.diasNaEtapa}d na etapa`}
        </span>
        {c.etiquetas.slice(0, ETIQUETAS_NA_FRENTE).map((e) => (
          <span className="etiqueta marcada" key={e}>
            {e}
          </span>
        ))}
        {c.etiquetas.length > ETIQUETAS_NA_FRENTE && (
          <span className="etiqueta" title={c.etiquetas.slice(ETIQUETAS_NA_FRENTE).join(", ")}>
            +{c.etiquetas.length - ETIQUETAS_NA_FRENTE}
          </span>
        )}
      </div>
      {c.previsao_fechamento && (
        <span className="card-sub">Previsão {formatarData(c.previsao_fechamento)}</span>
      )}
      <div className="card-linha">
        <span className="card-dono">{c.responsavel_nome ?? "Sem responsável"}</span>
        {v?.em && <span suppressHydrationWarning>{horaCurta(new Date(v.em), new Date(), fuso)}</span>}
      </div>
      <div className="card-acoes">
        <strong className="valor-inteiro">{formatarReais(c.valor_centavos)}</strong>
        {v && (
          <button
            type="button"
            id={`chat-${v.id}`}
            className="botao-icone"
            title="Abrir a conversa"
            aria-label={`Abrir a conversa com ${nome}${v.naoLidas ? `, ${v.naoLidas} não lidas` : ""}`}
            onClick={() => abrirChat(v.id)}
          >
            <IconeChat />
            {v.naoLidas > 0 && <span className="contador">{v.naoLidas > 99 ? "99+" : v.naoLidas}</span>}
          </button>
        )}
        <span className="botao-icone com-select" title="Mudar de etapa">
          <IconeFunil />
          <select
            aria-label={`Mudar ${nome} de etapa`}
            value={etapaId}
            onChange={(e) => {
              e.currentTarget.blur();
              aoMover(e.target.value);
            }}
          >
            {etapas.map((et) => (
              <option key={et.id} value={et.id}>
                {et.nome}
              </option>
            ))}
          </select>
        </span>
        {c.contatoId && (
          <button
            type="button"
            className="botao-icone"
            title="Etiquetas"
            aria-label={`Etiquetas de ${nome}`}
            onClick={aoEtiquetar}
          >
            <IconeEtiqueta />
          </button>
        )}
      </div>
    </article>
  );
}
