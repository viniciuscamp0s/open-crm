"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import type { EstadoForm } from "@/app/_acoes";
import type { RespostaConexao } from "@/server/whatsapp/canal";

// Conectar pelo QR (celular lendo a tela) ou pelo código de pareamento (para quem só tem o celular:
// digita o código em WhatsApp > Aparelhos conectados > Conectar com número de telefone). Enquanto espera,
// pergunta o estado a cada 4 s e recarrega a tela quando conectar.

type Props = {
  conectar: (e: EstadoForm, d: FormData) => Promise<EstadoForm>;
  atualizar: () => Promise<{ estado: string | null }>;
};

export function Conexao({ conectar, atualizar }: Props) {
  const [modo, setModo] = useState<"qr" | "codigo">("qr");
  const [estado, despachar, pendente] = useActionState(conectar, {});
  const router = useRouter();
  const resposta = estado.ok ? (estado.dados as RespostaConexao) : null;

  useEffect(() => {
    if (!resposta) return;
    const id = setInterval(async () => {
      const r = await atualizar();
      if (r.estado === "conectado") {
        clearInterval(id);
        router.refresh();
      }
    }, 4000);
    return () => clearInterval(id);
  }, [resposta, atualizar, router]);

  return (
    <div className="pilha">
      <div className="botoes" role="tablist">
        <button type="button" className={`botao ${modo === "qr" ? "" : "secundario"}`} onClick={() => setModo("qr")}>
          QR code
        </button>
        <button
          type="button"
          className={`botao ${modo === "codigo" ? "" : "secundario"}`}
          onClick={() => setModo("codigo")}
        >
          Código de pareamento (só celular)
        </button>
      </div>
      <form action={despachar} className="form">
        <input type="hidden" name="modo" value={modo} />
        {modo === "codigo" && (
          <label>
            Número do WhatsApp que vai conectar
            <input name="numero" inputMode="tel" placeholder="(11) 98888-7777" required />
          </label>
        )}
        {estado.erro && (
          <p className="aviso erro" role="alert">
            {estado.erro.message}
          </p>
        )}
        <div className="botoes">
          <button type="submit" className="botao" disabled={pendente}>
            {pendente ? "Pedindo…" : modo === "qr" ? "Gerar QR code" : "Gerar código"}
          </button>
        </div>
      </form>
      {resposta?.qr && (
        <div>
          <img className="qr" src={resposta.qr} alt="QR code para conectar o WhatsApp" />
          <p className="sutil">
            No celular: WhatsApp &gt; Aparelhos conectados &gt; Conectar um aparelho, e aponte para o QR. Ele vence em
            cerca de 40 segundos; se vencer, gere de novo.
          </p>
        </div>
      )}
      {resposta?.codigo && (
        <div>
          <p className="codigo-pareamento">{resposta.codigo}</p>
          <p className="sutil">
            No celular: WhatsApp &gt; Aparelhos conectados &gt; Conectar um aparelho &gt; Conectar com número de telefone,
            e digite o código acima.
          </p>
        </div>
      )}
      {resposta && !resposta.qr && !resposta.codigo && (
        <p className="aviso">A Evolution não devolveu QR nem código. Se o WhatsApp já estava conectado, recarregue a página.</p>
      )}
    </div>
  );
}
