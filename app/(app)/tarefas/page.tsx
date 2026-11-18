import type { Metadata } from "next";
import Link from "next/link";
import { Formulario } from "@/app/_componentes/Formulario";
import { BotaoExcluir } from "@/app/_componentes/Paginacao";
import { exigir, fuso, texto } from "@/app/_dados";
import { type Balde, formatarDataHora } from "@/lib/agenda";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarAgenda, type TarefaNaAgenda } from "@/server/crm/tarefas";
import { listarMembros } from "@/server/espacos";
import { acaoConcluirTarefa, acaoExcluir, acaoSalvarTarefa } from "../actions";

export const metadata: Metadata = { title: "Tarefas" };

const BALDES: { balde: Balde; titulo: string }[] = [
  { balde: "atrasadas", titulo: "Atrasadas" },
  { balde: "hoje", titulo: "Hoje" },
  { balde: "proximas", titulo: "Próximas" },
  { balde: "sem_prazo", titulo: "Sem prazo" },
];

function Linha({ t }: { t: TarefaNaAgenda }) {
  return (
    <tr>
      <td style={{ width: 44 }}>
        <form action={acaoConcluirTarefa}>
          <input type="hidden" name="id" value={t.id} />
          <input type="hidden" name="concluida" value="1" />
          <button type="submit" className="botao secundario pequeno" aria-label={`Concluir ${t.titulo}`}>
            ✓
          </button>
        </form>
      </td>
      <td>
        <strong>{t.titulo}</strong>
        <div className="sutil">
          {t.contato_id && <Link href={`/contatos/${t.contato_id}`}>{t.contato_nome}</Link>}
          {t.negocio_id && (
            <>
              {t.contato_id ? " · " : ""}
              <Link href={`/negocios/${t.negocio_id}`}>{t.negocio_titulo}</Link>
            </>
          )}
        </div>
      </td>
      <td className={t.balde === "atrasadas" ? "etiqueta atraso" : "sutil"}>
        {t.vence_em ? formatarDataHora(t.vence_em, fuso()) : "—"}
      </td>
      <td className="sutil">{t.responsavel_nome ?? "—"}</td>
      <td style={{ width: 120 }}>
        <BotaoExcluir tipo="tarefa" id={t.id} acao={acaoExcluir} />
      </td>
    </tr>
  );
}

export default async function PaginaTarefas(props: PageProps<"/tarefas">) {
  const { ctx } = await sessaoAtual();
  const minhas = texto((await props.searchParams).ver) !== "todas";
  const agenda = exigir(await listarAgenda(ctx, { minhas }));
  const membros = exigir(await listarMembros(ctx));
  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>Tarefas</h1>
        <div className="botoes">
          <Link className={`botao pequeno ${minhas ? "" : "secundario"}`} href="/tarefas">
            Minhas
          </Link>
          <Link className={`botao pequeno ${minhas ? "secundario" : ""}`} href="/tarefas?ver=todas">
            Todas
          </Link>
        </div>
      </div>
      <details className="cartao">
        <summary>+ Nova tarefa</summary>
        <Formulario
          action={acaoSalvarTarefa}
          enviar="Criar tarefa"
          limparAoSalvar
          mensagemOk="Tarefa criada."
        >
          <div className="linha-form">
            <label>
              O que fazer
              <input name="titulo" required maxLength={200} />
            </label>
            <label>
              Prazo
              <input name="venceEm" type="datetime-local" />
            </label>
            <label>
              Responsável
              <select name="responsavelId" defaultValue={ctx.userId}>
                <option value="">—</option>
                {membros.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.nome}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Detalhes
            <textarea name="descricao" maxLength={5000} />
          </label>
        </Formulario>
      </details>
      {BALDES.map(({ balde, titulo }) => (
        <section key={balde} className="cartao tabela-rolagem">
          <h2>
            {titulo} <span className="sutil">({agenda[balde].length})</span>
          </h2>
          {agenda[balde].length === 0 ? (
            <p className="sutil">Nada aqui.</p>
          ) : (
            <table>
              <tbody>
                {agenda[balde].map((t) => (
                  <Linha key={t.id} t={t} />
                ))}
              </tbody>
            </table>
          )}
        </section>
      ))}
    </div>
  );
}
