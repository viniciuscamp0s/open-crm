"use client";

import { useMemo, useState, useTransition } from "react";
import type { DefinicaoCampo } from "@/lib/campos";
import { lerCsv, type TabelaCsv } from "@/lib/csv";
import {
  DESTINOS_FIXOS,
  type EntidadeImportavel,
  LINHAS_MAXIMAS,
  type Mapeamento,
  sugerirMapeamento,
} from "@/lib/importacao";
import type { RelatorioImportacao } from "@/server/crm/importar";
import { acaoImportar } from "./actions";

// Importação em três passos: escolher o arquivo, conferir o mapeamento (com prévia de 5 linhas) e importar.
// A leitura do CSV é a mesma de lib/csv.ts que o servidor usa: o que a prévia mostra é o que entra.

const BYTES_MAXIMOS = 2 * 1024 * 1024;
const NOMES: Record<EntidadeImportavel, string> = {
  contato: "Contatos",
  empresa: "Empresas",
  negocio: "Negócios",
};

export function Importador({ campos }: { campos: Record<EntidadeImportavel, DefinicaoCampo[]> }) {
  const [entidade, setEntidade] = useState<EntidadeImportavel>("contato");
  const [csv, setCsv] = useState("");
  const [tabela, setTabela] = useState<TabelaCsv | null>(null);
  const [mapa, setMapa] = useState<Mapeamento>({});
  const [erro, setErro] = useState<string | null>(null);
  const [relatorio, setRelatorio] = useState<RelatorioImportacao | null>(null);
  const [pendente, iniciar] = useTransition();

  const destinos = useMemo(
    () => [
      ...DESTINOS_FIXOS[entidade],
      ...campos[entidade].map((d) => ({ chave: `campo:${d.chave}`, rotulo: `${d.rotulo} (personalizado)` })),
    ],
    [entidade, campos],
  );

  async function escolherArquivo(arquivo: File | undefined) {
    setErro(null);
    setRelatorio(null);
    if (!arquivo) return;
    if (arquivo.size > BYTES_MAXIMOS) return setErro("O arquivo passa de 2 MB. Divida em partes menores.");
    const texto = await arquivo.text();
    const t = lerCsv(texto);
    if (t.linhas.length === 0) return setErro("A planilha não tem linhas para importar.");
    if (t.linhas.length > LINHAS_MAXIMAS)
      return setErro(`A planilha tem ${t.linhas.length} linhas; o limite é ${LINHAS_MAXIMAS}.`);
    setCsv(texto);
    setTabela(t);
    setMapa(sugerirMapeamento(t.cabecalho, entidade, campos[entidade]));
  }

  function trocarEntidade(nova: EntidadeImportavel) {
    setEntidade(nova);
    if (tabela) setMapa(sugerirMapeamento(tabela.cabecalho, nova, campos[nova]));
    setRelatorio(null);
  }

  function importar() {
    const mapeamento = Object.fromEntries(
      Object.entries(mapa)
        .filter(([, d]) => d)
        .map(([i, d]) => [String(i), d]),
    );
    iniciar(async () => {
      const r = await acaoImportar({ entidade, csv, mapeamento });
      if (r.ok) setRelatorio(r.data);
      else setErro(r.error.message);
    });
  }

  return (
    <div className="pilha">
      <section className="cartao form">
        <h2>1. Arquivo</h2>
        <div className="linha-form">
          <label>
            O que a planilha tem
            <select value={entidade} onChange={(e) => trocarEntidade(e.target.value as EntidadeImportavel)}>
              {Object.entries(NOMES).map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label>
            Planilha CSV (separada por ; ou ,)
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => escolherArquivo(e.target.files?.[0])}
            />
          </label>
        </div>
        <p className="sutil">
          No Excel ou no Google Planilhas: Arquivo → Salvar como / Fazer download → CSV. Até {LINHAS_MAXIMAS}{" "}
          linhas.
        </p>
      </section>
      {erro && (
        <p className="aviso erro" role="alert">
          {erro}
        </p>
      )}
      {tabela && (
        <section className="cartao pilha">
          <h2>2. Colunas</h2>
          <p className="sutil">Diga para onde vai cada coluna. Coluna sem destino é ignorada.</p>
          <div className="tabela-rolagem">
            <table>
              <thead>
                <tr>
                  <th>Coluna da planilha</th>
                  <th>Vai para</th>
                  <th>Exemplo</th>
                </tr>
              </thead>
              <tbody>
                {tabela.cabecalho.map((coluna, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a posição é a identidade da coluna (nomes podem repetir)
                  <tr key={`${coluna}-${i}`}>
                    <td>{coluna || `(coluna ${i + 1})`}</td>
                    <td>
                      <select
                        value={mapa[i] ?? ""}
                        onChange={(e) => setMapa({ ...mapa, [i]: e.target.value })}
                      >
                        <option value="">Ignorar</option>
                        {destinos.map((d) => (
                          <option key={d.chave} value={d.chave}>
                            {d.rotulo}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="sutil">
                      {tabela.linhas
                        .slice(0, 3)
                        .map((l) => l[i])
                        .filter(Boolean)
                        .join(" · ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="botoes">
            <button type="button" className="botao" disabled={pendente} onClick={importar}>
              {pendente ? "Importando…" : `3. Importar ${tabela.linhas.length} linhas`}
            </button>
          </div>
        </section>
      )}
      {relatorio && (
        <section className="cartao pilha" aria-live="polite">
          <h2>Resultado</h2>
          <p>
            <strong>{relatorio.criados}</strong> criados · <strong>{relatorio.atualizados}</strong>{" "}
            atualizados · <strong>{relatorio.erros}</strong> com erro
          </p>
          {relatorio.erros > 0 && (
            <div className="tabela-rolagem">
              <table>
                <thead>
                  <tr>
                    <th>Linha</th>
                    <th>Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {relatorio.linhas
                    .filter((l) => l.situacao === "erro")
                    .map((l) => (
                      <tr key={l.linha}>
                        <td>{l.linha}</td>
                        <td>{l.detalhe}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
