"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useTransition } from "react";
import { IconeFechar } from "@/app/_componentes/Icones";
import {
  acaoControlarConversa,
  acaoEnviarMensagem,
  acaoMensagensAnteriores,
  acaoSincronizarConversa,
} from "@/app/(app)/conversas/actions";
import { formatarDataHora } from "@/lib/agenda";
import { formatarTelefone } from "@/lib/telefone";
import type { ConversaAberta, MensagemNaTela } from "@/server/whatsapp/conversas";

// A conversa aberta: a mesma peça na página /conversas/[id] e ao lado do Kanban (com `aoFechar`).

const AUTOR: Record<string, string> = {
  contato: "",
  sdr: "SDR",
  humano: "Equipe",
  follow_up: "Follow-up",
  nutricao: "Nutrição",
  automacao: "Automação",
};
const STATUS: Record<string, string> = {
  pendente: "enviando…",
  enviada: "enviada",
  falhou: "não saiu",
  recebida: "",
};
const FASE: Record<string, string> = {
  cadencia: "em andamento",
  nutricao: "nutrição semanal",
  parado: "parado",
};
const SINCRONIZAR_MS = 5000;

// O que a pessoa estava escrevendo sobrevive a fechar e reabrir a conversa (some ao recarregar a página).
const rascunhos = new Map<string, string>();

function Bolha({ mensagem: m, fuso }: { mensagem: MensagemNaTela; fuso: string }) {
  const quem = m.autor === "humano" && m.autorNome ? m.autorNome : AUTOR[m.autor];
  return (
    <div className={`bolha ${m.direcao}${m.status === "falhou" ? " falhou" : ""}`}>
      {m.texto ?? `[${m.tipo}]`}
      <span className="meta">
        {[quem, formatarDataHora(m.criadoEm, fuso), STATUS[m.status]].filter(Boolean).join(" · ")}
        {m.status === "falhou" && m.erro ? ` (${m.erro})` : ""}
      </span>
    </div>
  );
}

function situacao(c: ConversaAberta, fuso: string): string {
  const partes: string[] = [];
  if (c.humano) partes.push("Atendimento humano: o SDR e o follow-up ficam quietos.");
  if (c.saiu) partes.push("O contato pediu para sair: nada automático sai para ele.");
  if (c.followUp) {
    const { fase, proximoEm, motivo } = c.followUp;
    const quando = proximoEm ? `, próximo em ${formatarDataHora(proximoEm, fuso)}` : "";
    const porque = fase === "parado" && motivo ? ` (${motivo.replace(/_/g, " ")})` : "";
    partes.push(`Follow-up: ${FASE[fase] ?? fase}${quando}${porque}.`);
  }
  return partes.join(" ");
}

type Props = { inicial: ConversaAberta; fuso: string; aoFechar?: () => void };

export function Conversa({ inicial, fuso, aoFechar }: Props) {
  const [conversa, setConversa] = useState(inicial);
  // Páginas mais antigas que a pessoa pediu; a sincronização troca só a página mais nova.
  const [antigas, setAntigas] = useState<MensagemNaTela[]>([]);
  const [temAnteriores, setTemAnteriores] = useState(inicial.temAnteriores);
  const [rascunho, setRascunho] = useState(() => rascunhos.get(inicial.id) ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const enviando = useRef(false);
  const lista = useRef<HTMLDivElement>(null);
  const noFim = useRef(true);
  const alturaAntes = useRef<number | null>(null);
  const daPagina = new Set(conversa.mensagens.map((m) => m.id));
  const mensagens = [...antigas.filter((m) => !daPagina.has(m.id)), ...conversa.mensagens];

  function escrever(texto: string) {
    rascunhos.set(conversa.id, texto);
    setRascunho(texto);
  }

  async function sincronizar() {
    const r = await acaoSincronizarConversa(conversa.id, conversa.versao);
    if (!r.ok || !r.data) return;
    const nova = r.data;
    // O que saiu da página mais nova passa para as antigas, para não abrir buraco no meio da conversa.
    if (antigas.length > 0) {
      const ids = new Set(nova.mensagens.map((m) => m.id));
      setAntigas(mensagens.filter((m) => !ids.has(m.id)));
    } else setTemAnteriores(nova.temAnteriores);
    setConversa(nova);
  }

  const conferir = useEffectEvent(sincronizar);
  useEffect(() => {
    let ocupado = false;
    const id = window.setInterval(async () => {
      if (ocupado || document.visibilityState !== "visible") return;
      ocupado = true;
      try {
        await conferir();
      } catch {
        // Sem conexão agora: a próxima volta tenta de novo.
      } finally {
        ocupado = false;
      }
    }, SINCRONIZAR_MS);
    return () => clearInterval(id);
  }, []);

  // Mensagem nova só puxa a rolagem para quem já estava no fim; página antiga mantém o ponto de leitura.
  const quantas = mensagens.length;
  const ultima = mensagens.at(-1)?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a rolagem acompanha a lista de mensagens
  useLayoutEffect(() => {
    const caixa = lista.current;
    if (!caixa) return;
    if (alturaAntes.current !== null) {
      caixa.scrollTop += caixa.scrollHeight - alturaAntes.current;
      alturaAntes.current = null;
    } else if (noFim.current) caixa.scrollTop = caixa.scrollHeight;
  }, [quantas, ultima]);

  function enviar() {
    const texto = rascunho.trim();
    if (!texto || enviando.current) return;
    enviando.current = true;
    noFim.current = true;
    escrever("");
    setErro(null);
    iniciar(async () => {
      const devolver = (motivo: string) => {
        setErro(motivo);
        // Se a pessoa já começou outra mensagem, a que falhou volta na frente, sem apagar a nova.
        const atual = rascunhos.get(conversa.id) ?? "";
        escrever(atual ? `${texto}\n${atual}` : texto);
      };
      try {
        const r = await acaoEnviarMensagem(conversa.id, texto);
        if (r.erro) devolver(r.erro.message);
        else await sincronizar();
      } catch {
        // Sem resposta: pode ter saído. Quem decide repetir é a pessoa, vendo a conversa.
        devolver("Sem resposta do servidor. Confira na conversa se a mensagem saiu antes de enviar de novo.");
      } finally {
        enviando.current = false;
      }
    });
  }

  function controlar(acao: string) {
    setErro(null);
    iniciar(async () => {
      const r = await acaoControlarConversa(conversa.id, acao);
      if (r.erro) setErro(r.erro.message);
      else await sincronizar();
    });
  }

  function carregarAnteriores() {
    const primeira = mensagens[0];
    if (!primeira) return;
    iniciar(async () => {
      const r = await acaoMensagensAnteriores(conversa.id, primeira.id);
      if (!r.ok) return setErro(r.error.message);
      noFim.current = false;
      alturaAntes.current = lista.current?.scrollHeight ?? null;
      setAntigas((atuais) => [...r.data.mensagens, ...atuais]);
      setTemAnteriores(r.data.temAnteriores);
    });
  }

  const info = situacao(conversa, fuso);
  return (
    <section
      className={aoFechar ? "conversa-aberta" : "conversa-aberta pagina"}
      aria-label={`Conversa com ${conversa.nome}`}
    >
      <header className="conversa-topo">
        <div className="conversa-quem">
          <h2>{conversa.nome}</h2>
          <p className="sutil">
            {conversa.telefone
              ? formatarTelefone(conversa.telefone)
              : "Sem telefone (contato anônimo do WhatsApp)"}{" "}
            ·{" "}
            <Link prefetch={false} href={`/contatos/${conversa.contatoId}`}>
              Abrir contato
            </Link>
          </p>
          <div className="selos">
            {conversa.negocio && (
              <Link prefetch={false} href={`/negocios/${conversa.negocio.id}`} className="etiqueta">
                <span className="bolinha" style={{ background: conversa.negocio.cor }} />
                {conversa.negocio.etapa}
              </Link>
            )}
            {conversa.etiquetas.map((e) => (
              <span className="etiqueta" key={e}>
                {e}
              </span>
            ))}
          </div>
        </div>
        {aoFechar && (
          <button type="button" className="botao-icone" aria-label="Fechar conversa" onClick={aoFechar}>
            <IconeFechar />
          </button>
        )}
      </header>
      <div className="botoes">
        <button
          type="button"
          className="botao secundario pequeno"
          disabled={pendente}
          onClick={() => controlar(conversa.humano ? "devolver" : "assumir")}
        >
          {conversa.humano ? "Devolver ao SDR" : "Assumir atendimento"}
        </button>
        <button
          type="button"
          className="botao secundario pequeno"
          disabled={pendente}
          onClick={() => controlar(conversa.pausado ? "retomar" : "pausar")}
        >
          {conversa.pausado ? "Retomar SDR" : "Pausar SDR"}
        </button>
      </div>
      {info && <p className="sutil conversa-info">{info}</p>}
      <div
        ref={lista}
        className="conversa"
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget;
          noFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
      >
        {temAnteriores && (
          <button
            type="button"
            className="botao secundario pequeno ver-antigas"
            disabled={pendente}
            onClick={carregarAnteriores}
          >
            Mensagens anteriores
          </button>
        )}
        {mensagens.length === 0 ? (
          <p className="sutil">Sem mensagens.</p>
        ) : (
          mensagens.map((m) => <Bolha key={m.id} mensagem={m} fuso={fuso} />)
        )}
      </div>
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      <form
        className="conversa-envio"
        onSubmit={(e) => {
          e.preventDefault();
          enviar();
        }}
      >
        <textarea
          aria-label="Mensagem"
          placeholder="Escreva a mensagem"
          rows={2}
          value={rascunho}
          maxLength={4000}
          onChange={(e) => escrever(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            enviar();
          }}
        />
        <button type="submit" className="botao" disabled={pendente || !rascunho.trim()}>
          Enviar
        </button>
      </form>
    </section>
  );
}
