"use client";

import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { Conversa } from "@/app/_componentes/Conversa";
import { IconeFechar } from "@/app/_componentes/Icones";
import { acaoAbrirConversa } from "@/app/(app)/conversas/actions";
import type { ConversaAberta } from "@/server/whatsapp/conversas";

// A conversa ao lado do Kanban. O id fica depois do # (/negocios#conversa=<id>): voltar fecha, recarregar mantém, e
// abrir ou fechar não vai ao servidor. No ?, o roteador do Next guardaria o endereço antigo e recarregaria a página.

const MUDOU = "open-crm:chat";

function conversaDoEndereco(): string | null {
  return new URLSearchParams(window.location.hash.slice(1)).get("conversa");
}

function ouvir(avisar: () => void): () => void {
  const eventos = ["popstate", "hashchange", MUDOU];
  for (const e of eventos) window.addEventListener(e, avisar);
  return () => {
    for (const e of eventos) window.removeEventListener(e, avisar);
  };
}

function irPara(id: string | null): void {
  const url = new URL(window.location.href);
  const abrindo = id !== null && conversaDoEndereco() === null;
  url.hash = id ? `conversa=${id}` : "";
  if (abrindo) window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
  window.dispatchEvent(new Event(MUDOU));
}

export function abrirChat(id: string): void {
  irPara(id);
}

export function ChatLateral({ fuso }: { fuso: string }) {
  const id = useSyncExternalStore(ouvir, conversaDoEndereco, () => null);
  const [aberta, setAberta] = useState<ConversaAberta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const painel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!id) return;
    let valendo = true;
    // Aberto pelo botão da saúde do funil, o painel pode estar fora da vista.
    painel.current?.scrollIntoView({ block: "nearest" });
    setErro(null);
    acaoAbrirConversa(id)
      .then((r) => {
        if (!valendo) return;
        if (r.ok) setAberta(r.data);
        else setErro(r.error.message);
      })
      .catch(() => valendo && setErro("Sem conexão. Feche e abra a conversa de novo."));
    return () => {
      valendo = false;
      setAberta(null);
    };
  }, [id]);

  function fechar() {
    irPara(null);
    document.getElementById(`chat-${id}`)?.focus();
  }

  const comTecla = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === "Escape" && !document.querySelector("dialog[open]")) fechar();
  });
  useEffect(() => {
    if (!id) return;
    document.addEventListener("keydown", comTecla);
    return () => document.removeEventListener("keydown", comTecla);
  }, [id]);

  if (!id) return null;
  return (
    <aside ref={painel} className="chat-lateral">
      {aberta?.id === id ? (
        <Conversa key={id} inicial={aberta} fuso={fuso} aoFechar={fechar} />
      ) : (
        <div className="chat-espera">
          <p className={erro ? "aviso erro" : "sutil"} role={erro ? "alert" : "status"}>
            {erro ?? "Abrindo a conversa…"}
          </p>
          <button type="button" className="botao-icone" aria-label="Fechar conversa" onClick={fechar}>
            <IconeFechar />
          </button>
        </div>
      )}
    </aside>
  );
}
