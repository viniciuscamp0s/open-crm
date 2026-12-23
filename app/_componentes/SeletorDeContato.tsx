"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Resultado } from "@/lib/resultado";

// Escolhe um contato buscando no servidor enquanto digita. Serve para qualquer tamanho de base: a lista fixa
// deixava contatos de fora e, ao salvar um negócio, soltava o contato que não estava nela.

type Opcao = { id: string; nome: string };
type Props = { buscar: (termo: string) => Promise<Resultado<Opcao[]>>; inicial?: Opcao | null };

export function SeletorDeContato({ buscar, inicial = null }: Props) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const [termo, setTermo] = useState(inicial?.nome ?? "");
  const [escolhido, setEscolhido] = useState<Opcao | null>(inicial);
  const [opcoes, setOpcoes] = useState<Opcao[] | null>(null);
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(-1);

  useEffect(() => {
    if (!aberto || escolhido) return;
    let valendo = true;
    const espera = setTimeout(async () => {
      const r = await buscar(termo).catch(() => null);
      if (!valendo) return;
      setOpcoes(r?.ok ? r.data : []);
      setAtivo(-1);
    }, 250);
    return () => {
      valendo = false;
      clearTimeout(espera);
    };
  }, [aberto, buscar, escolhido, termo]);

  // Nome digitado sem escolher ninguém não vira "sem contato" calado: o navegador pede a escolha ao salvar.
  useEffect(() => {
    campo.current?.setCustomValidity(
      termo.trim() && !escolhido ? "Escolha um contato da lista ou apague o texto." : "",
    );
  }, [termo, escolhido]);

  // O formulário limpa os campos depois de salvar (form.reset): a escolha acompanha.
  useEffect(() => {
    const form = campo.current?.form;
    const limpar = () => {
      setTermo(inicial?.nome ?? "");
      setEscolhido(inicial);
      setOpcoes(null);
    };
    form?.addEventListener("reset", limpar);
    return () => form?.removeEventListener("reset", limpar);
  }, [inicial]);

  function escolher(o: Opcao) {
    setEscolhido(o);
    setTermo(o.nome);
    setAberto(false);
  }

  return (
    <div className="seletor-contato">
      <label htmlFor={id}>Contato</label>
      <input type="hidden" name="contatoId" value={escolhido?.id ?? ""} />
      <input
        ref={campo}
        id={id}
        role="combobox"
        aria-expanded={aberto && !escolhido}
        aria-controls={`${id}-lista`}
        aria-activedescendant={ativo >= 0 ? `${id}-${ativo}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        value={termo}
        placeholder="Nome ou telefone"
        onFocus={() => setAberto(true)}
        onBlur={() => setAberto(false)}
        onChange={(e) => {
          setTermo(e.target.value);
          setEscolhido(null);
          setAberto(true);
        }}
        onKeyDown={(e) => {
          const lista = opcoes ?? [];
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setAtivo((a) => Math.max(0, Math.min(lista.length - 1, a + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (e.key === "Enter" && aberto && lista[ativo]) {
            e.preventDefault();
            escolher(lista[ativo]);
          } else if (e.key === "Escape") setAberto(false);
        }}
      />
      {aberto && !escolhido && (
        <div id={`${id}-lista`} role="listbox" aria-label="Contatos" className="opcoes-contato">
          {opcoes === null && <span className="sutil">Buscando…</span>}
          {opcoes?.length === 0 && <span className="sutil">Nenhum contato encontrado.</span>}
          {opcoes?.map((o, i) => (
            <button
              id={`${id}-${i}`}
              key={o.id}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={ativo === i}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => escolher(o)}
            >
              {o.nome}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
