import type { Metadata } from "next";
import Link from "next/link";
import { exigir, texto } from "@/app/_dados";
import { formatarReais } from "@/lib/dinheiro";
import { PERIODOS_DIAS } from "@/lib/painel";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarFunis } from "@/server/crm/funis";
import { carregarPainel } from "@/server/crm/painel";
import { listarAgenda } from "@/server/crm/tarefas";

export const metadata: Metadata = { title: "Painel" };

function Numero({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe?: string }) {
  return (
    <div className="cartao numero">
      <span className="rotulo">{rotulo}</span>
      <span className="valor">{valor}</span>
      {detalhe && <span className="sutil">{detalhe}</span>}
    </div>
  );
}

export default async function PaginaPainel(props: PageProps<"/painel">) {
  const { ctx } = await sessaoAtual();
  const sp = await props.searchParams;
  const funis = exigir(await listarFunis(ctx));
  const funilId = funis.some((f) => f.id === texto(sp.funil)) ? texto(sp.funil) : null;
  const painel = exigir(await carregarPainel(ctx, { periodo: texto(sp.periodo), funilId }));
  const agenda = exigir(await listarAgenda(ctx, { minhas: true }));
  const n = painel.numeros;
  const maior = Math.max(1, ...painel.etapas.map((e) => e.quantidade));
  const link = (mudanca: Record<string, string>) =>
    `/painel?${new URLSearchParams({ periodo: String(painel.periodoDias), ...(funilId ? { funil: funilId } : {}), ...mudanca })}`;
  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>Painel</h1>
        <div className="botoes">
          {funis.length > 1 && (
            <>
              <Link className={`botao pequeno ${funilId ? "secundario" : ""}`} href={link({ funil: "" })}>
                Funil padrão
              </Link>
              {funis
                .filter((f) => !f.padrao)
                .map((f) => (
                  <Link
                    key={f.id}
                    className={`botao pequeno ${funilId === f.id ? "" : "secundario"}`}
                    href={link({ funil: f.id })}
                  >
                    {f.nome}
                  </Link>
                ))}
            </>
          )}
          {PERIODOS_DIAS.map((p) => (
            <Link
              key={p}
              className={`botao pequeno ${painel.periodoDias === p ? "" : "secundario"}`}
              href={link({ periodo: String(p) })}
            >
              {p} dias
            </Link>
          ))}
        </div>
      </div>
      <div className="grade">
        <Numero
          rotulo="Negócios abertos"
          valor={String(n.abertos)}
          detalhe={formatarReais(n.valorAbertoCentavos)}
        />
        <Numero
          rotulo="Valor ponderado"
          valor={formatarReais(n.valorPonderadoCentavos)}
          detalhe="valor × probabilidade da etapa"
        />
        <Numero
          rotulo={`Conversão (${painel.periodoDias} dias)`}
          valor={n.conversaoPercentual === null ? "—" : `${n.conversaoPercentual.toLocaleString("pt-BR")}%`}
          detalhe={`${n.ganhosNoPeriodo} ganhos · ${n.perdidosNoPeriodo} perdidos`}
        />
        <Numero
          rotulo="Ticket médio"
          valor={n.ticketMedioCentavos === null ? "—" : formatarReais(n.ticketMedioCentavos)}
          detalhe={`ganho total ${formatarReais(n.valorGanhoCentavos)}`}
        />
        <Numero
          rotulo="Parados"
          valor={String(n.parados)}
          detalhe="mais tempo na etapa do que o prazo dela"
        />
        <Numero
          rotulo="Previstos (30 dias)"
          valor={String(n.previstosQuantidade)}
          detalhe={formatarReais(n.previstosValorCentavos)}
        />
      </div>
      <div className="duas">
        <section className="cartao pilha">
          <h2>Funil por etapa</h2>
          {painel.etapas.map((e) => (
            <div key={e.id} className="pilha" style={{ gap: 4 }}>
              <div className="botoes" style={{ justifyContent: "space-between" }}>
                <span>{e.nome}</span>
                <span className="sutil">
                  {e.quantidade} · {formatarReais(e.somaCentavos)}
                </span>
              </div>
              <div className="barra" role="img" aria-label={`${e.nome}: ${e.quantidade} negócios`}>
                <span style={{ width: `${(e.quantidade / maior) * 100}%`, background: e.cor }} />
              </div>
            </div>
          ))}
        </section>
        <section className="cartao pilha">
          <h2>Minha agenda</h2>
          <p>
            <strong>{agenda.atrasadas.length}</strong> atrasadas · <strong>{agenda.hoje.length}</strong> para
            hoje · <strong>{agenda.proximas.length}</strong> próximas
          </p>
          {[...agenda.atrasadas, ...agenda.hoje].slice(0, 6).map((t) => (
            <div key={t.id} className={t.balde === "atrasadas" ? "etiqueta atraso" : "etiqueta"}>
              {t.titulo}
            </div>
          ))}
          <Link href="/tarefas" className="botao secundario pequeno">
            Abrir tarefas
          </Link>
        </section>
      </div>
    </div>
  );
}
