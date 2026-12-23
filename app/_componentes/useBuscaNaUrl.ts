"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";

const ESPERA_MS = 300;

/**
 * Filtros que moram no endereço. O controle mostra a escolha na hora, antes de o servidor responder, e dois cliques
 * seguidos somam: o segundo parte do endereço que o primeiro pediu, não do que ainda está na barra.
 * A busca digitada espera a pessoa parar e nunca é trocada com o campo em foco (letra digitada não some).
 *
 * A troca é sempre por router.replace. history.replaceState seguido de router.refresh() deixa o roteador do Next com
 * a busca antiga na memória e, de vez em quando, recarrega a página inteira (some o foco e o que foi carregado).
 */
export function useBuscaNaUrl() {
  const router = useRouter();
  const doEndereco = useSearchParams();
  const pedida = useRef<string | null>(null);
  const [escolha, setEscolha] = useState<string | null>(null);
  const parametros = new URLSearchParams(escolha ?? doEndereco);
  const aplicada = parametros.get("busca") ?? "";
  const [termo, setTermo] = useState(aplicada);
  const [pendente, iniciar] = useTransition();
  const emFoco = useRef(false);

  function mudar(alterar: (p: URLSearchParams) => void) {
    const p = new URLSearchParams(pedida.current ?? window.location.search);
    alterar(p);
    pedida.current = p.toString();
    setEscolha(pedida.current);
    const { pathname, hash } = window.location;
    iniciar(() => router.replace(`${pathname}${p.size ? `?${p}` : ""}${hash}`, { scroll: false }));
  }
  useEffect(() => {
    if (pendente) return;
    pedida.current = null;
    setEscolha(null);
  }, [pendente]);
  function definir(nome: string, valores: string[]) {
    mudar((p) => {
      p.delete(nome);
      for (const v of valores) if (v) p.append(nome, v);
    });
  }
  /** Liga ou desliga um valor de um filtro que aceita vários. */
  function alternar(nome: string, valor: string) {
    mudar((p) => {
      if (p.has(nome, valor)) p.delete(nome, valor);
      else p.append(nome, valor);
    });
  }
  function limpar(nomes: string[]) {
    setTermo("");
    mudar((p) => {
      for (const nome of nomes) p.delete(nome);
    });
  }

  useEffect(() => {
    if (!emFoco.current) setTermo(aplicada);
  }, [aplicada]);
  const buscar = useEffectEvent(() => definir("busca", [termo.trim()]));
  useEffect(() => {
    if (termo.trim() === aplicada) return;
    const id = window.setTimeout(buscar, ESPERA_MS);
    return () => clearTimeout(id);
  }, [termo, aplicada]);

  const campo = {
    type: "search",
    value: termo,
    maxLength: 100,
    onFocus: () => {
      emFoco.current = true;
    },
    onBlur: () => {
      emFoco.current = false;
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTermo(e.target.value),
  } as const;
  return { campo, definir, alternar, limpar, pendente, parametros };
}
