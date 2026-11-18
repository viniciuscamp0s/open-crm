import { exigir, fuso } from "@/app/_dados";
import { acaoConcluirTarefa, acaoNota, acaoSalvarTarefa } from "@/app/(app)/actions";
import { formatarDataHora } from "@/lib/agenda";
import type { Ctx } from "@/server/crm/base";
import type { EventoComAutor } from "@/server/crm/linha-do-tempo";
import { listarAgenda } from "@/server/crm/tarefas";
import { listarMembros } from "@/server/espacos";
import { Formulario } from "./Formulario";
import { LinhaDoTempo } from "./LinhaDoTempo";

// Coluna lateral das telas de detalhe: tarefas ligadas, nova nota e linha do tempo.

type Alvo = { contatoId?: string; empresaId?: string; negocioId?: string };

export async function Atividades({
  ctx,
  alvo,
  caminho,
  eventos,
}: {
  ctx: Ctx;
  alvo: Alvo;
  caminho: string;
  eventos: EventoComAutor[];
}) {
  const agenda = exigir(await listarAgenda(ctx, alvo));
  const membros = exigir(await listarMembros(ctx));
  const tarefas = [...agenda.atrasadas, ...agenda.hoje, ...agenda.proximas, ...agenda.sem_prazo];
  const ocultos = Object.entries(alvo).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  return (
    <div className="pilha">
      <section className="cartao pilha">
        <h2>Tarefas</h2>
        {tarefas.length === 0 && <p className="sutil">Nenhuma tarefa aberta.</p>}
        {tarefas.map((t) => (
          <form key={t.id} action={acaoConcluirTarefa} className="botoes">
            <input type="hidden" name="id" value={t.id} />
            <input type="hidden" name="concluida" value="1" />
            <input type="hidden" name="caminho" value={caminho} />
            <button type="submit" className="botao secundario pequeno" aria-label={`Concluir ${t.titulo}`}>
              ✓
            </button>
            <span>
              {t.titulo}
              <span className={`sutil ${t.balde === "atrasadas" ? "etiqueta atraso" : ""}`}>
                {" "}
                {t.vence_em ? formatarDataHora(t.vence_em, fuso()) : "sem prazo"}
              </span>
            </span>
          </form>
        ))}
        <details>
          <summary className="sutil" style={{ cursor: "pointer" }}>
            + Nova tarefa
          </summary>
          <Formulario action={acaoSalvarTarefa} enviar="Criar tarefa" limparAoSalvar>
            {ocultos}
            <input type="hidden" name="caminho" value={caminho} />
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
              <select name="responsavelId" defaultValue={ctx.userId ?? ""}>
                <option value="">—</option>
                {membros.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.nome}
                  </option>
                ))}
              </select>
            </label>
          </Formulario>
        </details>
      </section>
      <section className="cartao pilha">
        <h2>Linha do tempo</h2>
        <Formulario action={acaoNota} enviar="Registrar nota" limparAoSalvar>
          {ocultos}
          <input type="hidden" name="caminho" value={caminho} />
          <label>
            Nova nota
            <textarea name="texto" required maxLength={5000} placeholder="O que aconteceu?" />
          </label>
        </Formulario>
        <LinhaDoTempo eventos={eventos} fuso={fuso()} />
      </section>
    </div>
  );
}
