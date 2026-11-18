import type { Metadata } from "next";
import Link from "next/link";
import { Formulario } from "@/app/_componentes/Formulario";
import { exigir, fuso } from "@/app/_dados";
import { formatarDataHora } from "@/lib/agenda";
import { formatarTelefone } from "@/lib/telefone";
import { sessaoAtual } from "@/server/auth/sessao";
import type { MensagemNaTela } from "@/server/whatsapp/conversas";
import { abrirConversa } from "@/server/whatsapp/conversas";
import { acaoControlar, acaoEnviar } from "../actions";
import { Atualizador } from "../Atualizador";

export const metadata: Metadata = { title: "Conversa" };

const AUTOR: Record<string, string> = {
  contato: "",
  sdr: "SDR",
  humano: "Equipe",
  follow_up: "Follow-up",
  nutricao: "Nutrição",
};
const STATUS: Record<string, string> = { pendente: "enviando…", enviada: "enviada", falhou: "não saiu", recebida: "" };
const FASE: Record<string, string> = { cadencia: "em andamento", nutricao: "nutrição semanal", parado: "parado" };

function Bolha({ m }: { m: MensagemNaTela }) {
  const quem = m.autor === "humano" && m.autorNome ? m.autorNome : AUTOR[m.autor];
  const conteudo = m.texto ?? `[${m.tipo}]`;
  return (
    <div className={`bolha ${m.direcao}${m.status === "falhou" ? " falhou" : ""}`}>
      {conteudo}
      <span className="meta">
        {[quem, formatarDataHora(m.criadoEm, fuso()), STATUS[m.status]].filter(Boolean).join(" · ")}
        {m.status === "falhou" && m.erro ? ` (${m.erro})` : ""}
      </span>
    </div>
  );
}

function Controle({ conversaId, acao, rotulo }: { conversaId: string; acao: string; rotulo: string }) {
  return (
    <form action={acaoControlar}>
      <input type="hidden" name="conversaId" value={conversaId} />
      <input type="hidden" name="acao" value={acao} />
      <button type="submit" className="botao secundario pequeno">
        {rotulo}
      </button>
    </form>
  );
}

export default async function PaginaConversa(props: PageProps<"/conversas/[id]">) {
  const { ctx } = await sessaoAtual();
  const { id } = await props.params;
  const c = exigir(await abrirConversa(ctx, id));
  return (
    <div className="pilha">
      <Atualizador />
      <div className="cabecalho">
        <div>
          <h1>{c.nome}</h1>
          <p className="sutil">
            {c.telefone ? formatarTelefone(c.telefone) : "Sem telefone (contato anônimo do WhatsApp)"} ·{" "}
            <Link href={`/contatos/${c.contatoId}`}>Abrir contato</Link> · <Link href="/conversas">Voltar</Link>
          </p>
        </div>
        <div className="botoes">
          {c.humano ? (
            <Controle conversaId={c.id} acao="devolver" rotulo="Devolver ao SDR" />
          ) : (
            <Controle conversaId={c.id} acao="assumir" rotulo="Assumir atendimento" />
          )}
          {c.pausado ? (
            <Controle conversaId={c.id} acao="retomar" rotulo="Retomar SDR" />
          ) : (
            <Controle conversaId={c.id} acao="pausar" rotulo="Pausar SDR nesta conversa" />
          )}
        </div>
      </div>
      <p className="sutil">
        {c.humano ? "Atendimento humano: o SDR e o follow-up ficam quietos. " : ""}
        {c.saiu ? "O contato pediu para sair: nada automático sai para ele. " : ""}
        {c.followUp
          ? `Follow-up: ${FASE[c.followUp.fase] ?? c.followUp.fase}${
              c.followUp.proximoEm ? `, próximo em ${formatarDataHora(c.followUp.proximoEm, fuso())}` : ""
            }${c.followUp.fase === "parado" && c.followUp.motivo ? ` (${c.followUp.motivo.replace(/_/g, " ")})` : ""}.`
          : ""}
      </p>
      <div className="conversa" aria-live="polite">
        {c.mensagens.length === 0 ? <p className="sutil">Sem mensagens.</p> : c.mensagens.map((m) => <Bolha key={m.id} m={m} />)}
      </div>
      <Formulario action={acaoEnviar} enviar="Enviar" limparAoSalvar>
        <input type="hidden" name="conversaId" value={c.id} />
        <label>
          Mensagem
          <textarea name="texto" rows={3} maxLength={4000} required />
        </label>
      </Formulario>
    </div>
  );
}
