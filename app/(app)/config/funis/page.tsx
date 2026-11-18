import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/app/_componentes/Formulario";
import { exigir } from "@/app/_dados";
import { pode } from "@/lib/papeis";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarFunis } from "@/server/crm/funis";
import {
  acaoExcluirEtapa,
  acaoExcluirFunil,
  acaoMoverEtapa,
  acaoSalvarEtapa,
  acaoSalvarFunil,
} from "../actions";

export const metadata: Metadata = { title: "Funis e etapas" };

export default async function PaginaFunis() {
  const { ctx } = await sessaoAtual();
  if (!pode(ctx.papel, "configurar")) redirect("/painel");
  const funis = exigir(await listarFunis(ctx));
  return (
    <div className="pilha">
      <div className="cabecalho">
        <div>
          <p className="sutil">
            <Link href="/config">Configurações</Link>
          </p>
          <h1>Funis e etapas</h1>
        </div>
      </div>
      {funis.map((f) => {
        const ordem = f.etapas.map((e) => e.id).join(",");
        return (
          <section key={f.id} className="cartao pilha">
            <Formulario action={acaoSalvarFunil} enviar="Salvar funil" className="botoes">
              <input type="hidden" name="id" value={f.id} />
              <input
                name="nome"
                defaultValue={f.nome}
                required
                maxLength={80}
                aria-label="Nome do funil"
                style={{ maxWidth: 280 }}
              />
              <label className="marcar">
                <input type="checkbox" name="padrao" defaultChecked={f.padrao} disabled={f.padrao} /> Padrão
              </label>
            </Formulario>
            <div className="tabela-rolagem">
              <table>
                <thead>
                  <tr>
                    <th>Ordem</th>
                    <th>Etapa (nome, cor, prazo em dias, probabilidade %)</th>
                    <th>Excluir</th>
                  </tr>
                </thead>
                <tbody>
                  {f.etapas.map((e, i) => (
                    <tr key={e.id}>
                      <td>
                        <div className="botoes">
                          {(["cima", "baixo"] as const).map((direcao) => (
                            <form key={direcao} action={acaoMoverEtapa}>
                              <input type="hidden" name="id" value={e.id} />
                              <input type="hidden" name="funilId" value={f.id} />
                              <input type="hidden" name="ordem" value={ordem} />
                              <input type="hidden" name="direcao" value={direcao} />
                              <button
                                type="submit"
                                className="botao secundario pequeno"
                                disabled={direcao === "cima" ? i === 0 : i === f.etapas.length - 1}
                                aria-label={`Mover ${e.nome} para ${direcao}`}
                              >
                                {direcao === "cima" ? "↑" : "↓"}
                              </button>
                            </form>
                          ))}
                        </div>
                      </td>
                      <td>
                        <Formulario action={acaoSalvarEtapa} enviar="Salvar" className="botoes">
                          <input type="hidden" name="id" value={e.id} />
                          <input type="hidden" name="funilId" value={f.id} />
                          <input
                            name="nome"
                            defaultValue={e.nome}
                            required
                            maxLength={60}
                            aria-label="Nome"
                            style={{ maxWidth: 180 }}
                          />
                          <input
                            name="cor"
                            type="color"
                            defaultValue={e.cor}
                            aria-label="Cor"
                            style={{ maxWidth: 56 }}
                          />
                          <input
                            name="prazoDias"
                            type="number"
                            min={1}
                            max={365}
                            defaultValue={e.prazo_dias ?? ""}
                            placeholder="prazo"
                            aria-label="Prazo em dias"
                            style={{ maxWidth: 90 }}
                          />
                          <input
                            name="probabilidade"
                            type="number"
                            min={0}
                            max={100}
                            defaultValue={e.probabilidade}
                            aria-label="Probabilidade"
                            style={{ maxWidth: 80 }}
                          />
                        </Formulario>
                      </td>
                      <td>
                        <Formulario action={acaoExcluirEtapa} enviar="Excluir" className="botoes">
                          <input type="hidden" name="id" value={e.id} />
                          <select
                            name="moverPara"
                            defaultValue=""
                            aria-label="Mover negócios para"
                            style={{ maxWidth: 160 }}
                          >
                            <option value="">negócios vão para…</option>
                            {f.etapas
                              .filter((o) => o.id !== e.id)
                              .map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.nome}
                                </option>
                              ))}
                          </select>
                        </Formulario>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Formulario action={acaoSalvarEtapa} enviar="+ Adicionar etapa" className="botoes" limparAoSalvar>
              <input type="hidden" name="funilId" value={f.id} />
              <input
                name="nome"
                required
                maxLength={60}
                placeholder="Nova etapa"
                aria-label="Nome da nova etapa"
                style={{ maxWidth: 220 }}
              />
              <input
                name="cor"
                type="color"
                defaultValue="#64748b"
                aria-label="Cor"
                style={{ maxWidth: 56 }}
              />
              <input
                name="probabilidade"
                type="number"
                min={0}
                max={100}
                defaultValue={50}
                aria-label="Probabilidade"
                style={{ maxWidth: 80 }}
              />
            </Formulario>
            {!f.padrao && (
              <Formulario action={acaoExcluirFunil} enviar="Excluir este funil" className="botoes">
                <input type="hidden" name="id" value={f.id} />
              </Formulario>
            )}
          </section>
        );
      })}
      <section className="cartao">
        <h2>Novo funil</h2>
        <Formulario action={acaoSalvarFunil} enviar="Criar funil" limparAoSalvar>
          <label>
            Nome
            <input name="nome" required maxLength={80} placeholder="Pós-venda, Parcerias…" />
          </label>
        </Formulario>
      </section>
    </div>
  );
}
