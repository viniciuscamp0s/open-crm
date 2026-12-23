"use client";

import { type ReactNode, useActionState, useEffect, useRef } from "react";
import type { EstadoForm } from "@/app/_acoes";

// Formulário ligado a uma ação de servidor: mostra o erro (código traduzido em lib/erros.ts), marca os
// campos inválidos e, se pedido, limpa depois de salvar. Cada ação devolve EstadoForm (app/_acoes.ts).

type Props = {
  action: (estado: EstadoForm, dados: FormData) => Promise<EstadoForm>;
  children: ReactNode;
  enviar?: string;
  limparAoSalvar?: boolean;
  mensagemOk?: string;
  className?: string;
  extras?: ReactNode;
};

export function Formulario({
  action,
  children,
  enviar = "Salvar",
  limparAoSalvar,
  mensagemOk,
  className,
  extras,
}: Props) {
  const [estado, despachar, pendente] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);
  // Dois cliques antes de o botão travar mandariam o formulário duas vezes.
  const enviando = useRef(false);
  useEffect(() => {
    if (!pendente) enviando.current = false;
  }, [pendente]);

  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    for (const el of form.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
    for (const nome of estado.erro?.campos ?? [])
      form.querySelector(`[name="${CSS.escape(nome)}"]`)?.setAttribute("aria-invalid", "true");
    if (estado.ok && limparAoSalvar) form.reset();
  }, [estado, limparAoSalvar]);

  return (
    <form
      ref={ref}
      action={despachar}
      className={className ?? "form"}
      onSubmit={(e) => {
        if (enviando.current) e.preventDefault();
        enviando.current = true;
      }}
    >
      {children}
      {estado.erro && (
        <p className="aviso erro" role="alert">
          {estado.erro.message}
          {estado.erro.code === "campos_obrigatorios" && estado.erro.campos?.length
            ? ` (${estado.erro.campos.join(", ")})`
            : ""}
        </p>
      )}
      {estado.ok && mensagemOk && (
        <p className="aviso ok" role="status">
          {mensagemOk}
        </p>
      )}
      <div className="botoes">
        <button type="submit" className="botao" disabled={pendente}>
          {pendente ? "Salvando…" : enviar}
        </button>
        {extras}
      </div>
    </form>
  );
}
