"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Resultado } from "@/lib/resultado";

// Recarregar no meio de um arrasto ou com um menu aberto tiraria o chão da pessoa. Digitar não atrapalha: o
// texto dos campos vive no navegador e sobrevive à atualização.
function pessoaEstaInteragindo(): boolean {
  return (
    document.activeElement instanceof HTMLSelectElement ||
    Boolean(document.querySelector('[data-arrastando="true"], dialog[open]'))
  );
}

export function Atualizador({
  consultar,
  segundos = 8,
}: {
  consultar: () => Promise<Resultado<string>>;
  segundos?: number;
}) {
  const router = useRouter();
  const versao = useRef<string | null>(null);
  const consultando = useRef(false);
  const mudou = useRef(false);

  useEffect(() => {
    let ativo = true;
    async function conferir() {
      if (!ativo || consultando.current || document.visibilityState !== "visible") return;
      consultando.current = true;
      try {
        const resposta = await consultar();
        if (!ativo || !resposta.ok) return;
        if (versao.current === null) versao.current = resposta.data;
        else if (versao.current !== resposta.data) {
          versao.current = resposta.data;
          mudou.current = true;
        }
        if (mudou.current && !pessoaEstaInteragindo()) {
          mudou.current = false;
          router.refresh();
        }
      } catch {
        // Sem conexão agora: a próxima volta tenta de novo.
      } finally {
        consultando.current = false;
      }
    }
    const id = window.setInterval(conferir, segundos * 1000);
    const aoVoltar = () => {
      if (document.visibilityState === "visible") void conferir();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    void conferir();
    return () => {
      ativo = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [consultar, router, segundos]);
  return null;
}
