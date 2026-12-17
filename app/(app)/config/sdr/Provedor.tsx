"use client";

import { useState } from "react";
import type { ProvedorIA } from "@/server/db/tipos";

export function EscolhaProvedor({
  provedor,
  modelo,
  padroes,
}: {
  provedor: ProvedorIA;
  modelo: string;
  padroes: Record<ProvedorIA, string>;
}) {
  const [atual, setAtual] = useState(provedor);
  const [modeloAtual, setModeloAtual] = useState(modelo);
  return (
    <div className="linha-form">
      <label>
        Provedor de IA
        <select
          name="provedor"
          value={atual}
          onChange={(e) => {
            const novo = e.target.value as ProvedorIA;
            setAtual(novo);
            setModeloAtual(padroes[novo]);
          }}
        >
          <option value="groq">Groq (grátis)</option>
          <option value="anthropic">Anthropic (Claude)</option>
          <option value="openai">OpenAI</option>
        </select>
      </label>
      <label>
        Modelo (vazio = padrão do provedor)
        <input name="modelo" value={modeloAtual} onChange={(e) => setModeloAtual(e.target.value)} />
      </label>
    </div>
  );
}
