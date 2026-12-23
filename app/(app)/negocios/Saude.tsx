"use client";

import { type ReactNode, useEffect, useState } from "react";
import { formatarReais } from "@/lib/dinheiro";
import { desenharFunil, porcentagemDeAvanco } from "@/lib/quadro/saude-desenho";
import { haQuanto } from "@/lib/quadro/tempo";
import type { SaudeDoFunil } from "@/server/crm/saude";
import { abrirChat } from "./ChatLateral";

// Saúde do funil, em cima do Kanban. Recolhida é uma faixa; aberta, três blocos: funil agora, avanço por etapa
// e quem espera a equipe. A escolha de abrir fica no navegador da pessoa.

const CHAVE = "oc_saude_aberta";
const LARGURA = 180;
const ALTURA = 26;

function FunilAgora({ s }: { s: SaudeDoFunil }) {
  const trapezios = desenharFunil(
    s.etapas.map((e) => e.agora),
    LARGURA,
    ALTURA,
  );
  return (
    <section>
      <h3>Funil agora</h3>
      <ul className="funil">
        {s.etapas.map((e, i) => (
          <li key={e.id}>
            <svg viewBox={`0 0 ${LARGURA} ${ALTURA}`} width={LARGURA} height={ALTURA} aria-hidden="true">
              <polygon points={trapezios[i]?.pontos} fill={e.cor} />
            </svg>
            <strong>{e.agora}</strong>
            <span>{e.nome}</span>
          </li>
        ))}
      </ul>
      <div className="selos">
        <span className="etiqueta ganho">{s.ganhos} ganhos</span>
        <span className="etiqueta perdido">{s.perdidos} perdidos</span>
      </div>
      {s.motivos.length > 0 && (
        <p className="sutil">
          Motivos de perda: {s.motivos.map((m) => `${m.motivo} (${m.quantos})`).join(", ")}
        </p>
      )}
    </section>
  );
}

function Avanco({ s }: { s: SaudeDoFunil }) {
  const maior = Math.max(1, s.etapas[0]?.chegaram ?? 0);
  return (
    <section>
      <h3>Avanço por etapa</h3>
      <ol className="avanco">
        {s.etapas.map((e, i) => {
          const proxima = s.etapas[i + 1]?.chegaram ?? s.ganhos;
          return (
            <li key={e.id}>
              <strong>{e.chegaram}</strong>
              <span className="avanco-area">
                <span style={{ height: `${(e.chegaram / maior) * 100}%`, background: e.cor }} />
              </span>
              <span className="avanco-nome">{e.nome}</span>
              <span className="sutil">
                {porcentagemDeAvanco(e.chegaram, proxima)} {i + 1 < s.etapas.length ? "avançam" : "ganham"}
              </span>
              <span className="avanco-perda">{e.perdidos > 0 ? `${e.perdidos} perdidos` : ""}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Espera({ s }: { s: SaudeDoFunil }) {
  const { quantos, maisAntigo } = s.espera;
  return (
    <section>
      <h3>Esperando a equipe</h3>
      <p className="numero">
        <span className="valor">{quantos}</span>
        <span className="rotulo">
          {maisAntigo ? (
            <span suppressHydrationWarning>
              O mais antigo é {maisAntigo.nome}, {haQuanto(new Date(maisAntigo.desde), new Date())}.
            </span>
          ) : (
            "Ninguém esperando resposta."
          )}
        </span>
      </p>
      {maisAntigo && (
        <button type="button" className="botao" onClick={() => abrirChat(maisAntigo.conversaId)}>
          Responder o mais antigo
        </button>
      )}
      <p className="sutil saude-valores">
        Em aberto: <strong className="valor-inteiro">{formatarReais(s.valorAbertoCentavos)}</strong>
        <br />
        Ganho: <strong className="valor-inteiro">{formatarReais(s.valorGanhoCentavos)}</strong>
      </p>
    </section>
  );
}

export function Saude({ saude }: { saude: SaudeDoFunil }) {
  const [aberta, setAberta] = useState(false);
  useEffect(() => {
    try {
      setAberta(localStorage.getItem(CHAVE) === "1");
    } catch {
      // Navegador sem armazenamento: fica recolhida.
    }
  }, []);

  function alternar() {
    setAberta(!aberta);
    try {
      localStorage.setItem(CHAVE, aberta ? "0" : "1");
    } catch {
      // Só não lembra da escolha.
    }
  }

  let corpo: ReactNode = null;
  if (aberta)
    corpo = (
      <div className="saude-corpo" id="saude-corpo">
        <FunilAgora s={saude} />
        <Avanco s={saude} />
        <Espera s={saude} />
      </div>
    );
  return (
    <section className="saude" aria-label="Saúde do funil">
      <button
        type="button"
        className="saude-barra"
        aria-expanded={aberta}
        aria-controls="saude-corpo"
        onClick={alternar}
      >
        <strong>Saúde do funil</strong>
        <span className="sutil">
          {saude.total} {saude.total === 1 ? "lead" : "leads"} no total
        </span>
        <span className={saude.espera.quantos ? "etiqueta atraso" : "etiqueta"}>
          {saude.espera.quantos} esperando a equipe
        </span>
        <span className="saude-abre">{aberta ? "Recolher" : "Abrir"}</span>
      </button>
      {corpo}
    </section>
  );
}
