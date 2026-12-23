"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { lerEtiquetas } from "@/lib/automacoes/etiquetas";
import { acaoDefinirEtiquetas } from "./actions";

// Marcar, tirar e criar etiqueta do contato, sem sair do quadro.

type Props = {
  contatoId: string;
  nome: string;
  atuais: string[];
  existentes: string[];
  aoSalvar: (contatoId: string, etiquetas: string[]) => void;
  aoFechar: () => void;
};

export function Etiquetas({ contatoId, nome, atuais, existentes, aoSalvar, aoFechar }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [marcadas, setMarcadas] = useState(atuais);
  const [nova, setNova] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const todas = [...new Set([...atuais, ...marcadas, ...existentes])].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );

  useEffect(() => {
    dialogo.current?.showModal();
  }, []);

  function salvar() {
    // O que ficou digitado e não foi adicionado também vale: ninguém escreve uma etiqueta para perdê-la.
    const etiquetas = lerEtiquetas([...marcadas, ...nova.split(",")]);
    iniciar(async () => {
      const r = await acaoDefinirEtiquetas(contatoId, etiquetas);
      if (r.erro) return setErro(r.erro.message);
      aoSalvar(contatoId, etiquetas);
      dialogo.current?.close();
    });
  }

  return (
    <dialog ref={dialogo} className="dialogo" aria-label={`Etiquetas de ${nome}`} onClose={aoFechar}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          salvar();
        }}
      >
        <h2>Etiquetas de {nome}</h2>
        <div className="opcoes-etiqueta">
          {todas.map((e) => (
            <label className="marcar" key={e}>
              <input
                type="checkbox"
                checked={marcadas.includes(e)}
                onChange={() => setMarcadas((m) => (m.includes(e) ? m.filter((x) => x !== e) : [...m, e]))}
              />
              {e}
            </label>
          ))}
          {todas.length === 0 && <p className="sutil">Nenhuma etiqueta ainda. Crie a primeira abaixo.</p>}
        </div>
        <label>
          Nova etiqueta
          <input value={nova} maxLength={40} onChange={(e) => setNova(e.target.value)} />
        </label>
        {erro && (
          <p className="aviso erro" role="alert">
            {erro}
          </p>
        )}
        <div className="botoes">
          <button type="submit" className="botao" disabled={pendente}>
            {pendente ? "Salvando…" : "Salvar"}
          </button>
          <button type="button" className="botao secundario" onClick={() => dialogo.current?.close()}>
            Cancelar
          </button>
        </div>
      </form>
    </dialog>
  );
}
