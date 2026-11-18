import type { Metadata } from "next";
import Link from "next/link";
import { exigir, fuso, texto } from "@/app/_dados";
import { formatarDataHora } from "@/lib/agenda";
import { formatarTelefone } from "@/lib/telefone";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarConversas } from "@/server/whatsapp/conversas";
import { situacaoDoCanal } from "@/server/whatsapp/canal";
import { Atualizador } from "./Atualizador";

export const metadata: Metadata = { title: "Conversas" };

export default async function PaginaConversas(props: PageProps<"/conversas">) {
  const { ctx } = await sessaoAtual();
  const busca = texto((await props.searchParams).busca);
  const [conversas, canal] = await Promise.all([
    listarConversas(ctx, { busca }).then(exigir),
    situacaoDoCanal(ctx).then(exigir),
  ]);
  const conectado = canal.canal?.estado === "conectado";
  return (
    <div className="pilha">
      <Atualizador segundos={8} />
      <div className="cabecalho">
        <h1>Conversas</h1>
        <form className="botoes">
          <input name="busca" defaultValue={busca} placeholder="Nome ou telefone" aria-label="Buscar conversa" />
          <button type="submit" className="botao secundario">
            Buscar
          </button>
        </form>
      </div>
      {!conectado && (
        <p className="aviso">
          O WhatsApp deste espaço não está conectado. <Link href="/config/whatsapp">Conectar agora</Link>
        </p>
      )}
      {conversas.length === 0 ? (
        <p className="vazio">
          {busca ? "Nenhuma conversa encontrada." : "Nenhuma conversa ainda. Quando alguém escrever no WhatsApp conectado, ela aparece aqui."}
        </p>
      ) : (
        <div className="caixa">
          {conversas.map((c) => (
            <Link key={c.id} href={`/conversas/${c.id}`} className="item">
              <strong>
                {c.nome}
                {c.humano && <span className="etiqueta"> com a equipe</span>}
                {c.pausado && <span className="etiqueta"> SDR pausado</span>}
                {c.saiu && <span className="etiqueta perdido"> pediu para sair</span>}
              </strong>
              <span className="sutil">
                {c.naoLidas > 0 && <span className="contador">{c.naoLidas}</span>}{" "}
                {c.ultimaMensagemEm ? formatarDataHora(c.ultimaMensagemEm, fuso()) : ""}
              </span>
              <span className="previa">
                {c.telefone ? `${formatarTelefone(c.telefone)} · ` : ""}
                {c.previa ?? ""}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
