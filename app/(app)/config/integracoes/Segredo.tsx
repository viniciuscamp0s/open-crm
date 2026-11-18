"use client";

import { type ReactNode, useActionState } from "react";
import type { EstadoForm } from "@/app/_acoes";
import { mensagemDe } from "@/lib/erros";

// Formulário que cria algo com segredo (chave de API, segredo de webhook) e mostra o segredo uma vez só.

export function CriarComSegredo({
  action,
  campo,
  aviso,
  children,
  enviar,
}: {
  action: (e: EstadoForm, d: FormData) => Promise<EstadoForm>;
  campo: "chave" | "segredo";
  aviso: string;
  children: ReactNode;
  enviar: string;
}) {
  const [estado, despachar, pendente] = useActionState(action, {} as EstadoForm);
  const segredo = (estado.dados as Record<string, string> | undefined)?.[campo];
  return (
    <form action={despachar} className="form pilha">
      {children}
      <div className="botoes">
        <button type="submit" className="botao" disabled={pendente}>
          {pendente ? "Criando..." : enviar}
        </button>
      </div>
      {estado.erro && (
        <p className="aviso erro" role="alert">
          {mensagemDe(estado.erro.code)}
        </p>
      )}
      {segredo && (
        <div className="aviso" role="status">
          <p>{aviso}</p>
          <code className="copiavel">{segredo}</code>
        </div>
      )}
    </form>
  );
}
