import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/app/_componentes/Formulario";
import { exigir, fuso } from "@/app/_dados";
import { formatarDataHora } from "@/lib/agenda";
import { ABERTURA_PADRAO } from "@/lib/meta/abertura";
import { pode } from "@/lib/papeis";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarFunis } from "@/server/crm/funis";
import { listarPaginas, listarUltimosCadastros } from "@/server/meta/paginas";
import {
  acaoAssinarPagina,
  acaoAtualizarPagina,
  acaoCriarPagina,
  acaoExcluirPagina,
  acaoLigarPagina,
  acaoSoltarFreio,
  acaoTrocarToken,
} from "./actions";

export const metadata: Metadata = { title: "Cadastro da Meta" };

const ESTADO = {
  pendente: "Aguardando processamento",
  aberto: "Conversa aberta",
  sem_abertura: "Cadastro salvo, sem abertura",
  sem_whatsapp: "Número sem WhatsApp",
  atrasado: "Fora da janela de 6 horas",
  fora_do_teste: "Fora dos números de teste",
  ja_em_conversa: "Conversa já existia",
  freio: "Abertura pausada pelo freio",
  erro: "Falha ao processar",
};

export default async function PaginaMeta() {
  const { ctx } = await sessaoAtual();
  if (!pode(ctx.papel, "configurar")) redirect("/painel");
  const [paginas, cadastros, funis] = await Promise.all([
    listarPaginas(ctx).then(exigir),
    listarUltimosCadastros(ctx).then(exigir),
    listarFunis(ctx).then(exigir),
  ]);
  const etapas = funis.flatMap((funil) => funil.etapas.map((etapa) => ({ id: etapa.id, nome: `${funil.nome} · ${etapa.nome}` })));
  const webhook = `${process.env.APP_URL || "http://localhost:3000"}/api/meta/webhook`;
  const ambienteCompleto = !!process.env.META_APP_SECRET && !!process.env.META_VERIFY_TOKEN;
  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>Cadastro da Meta</h1>
        <Link className="botao secundario" href="/config/whatsapp">WhatsApp</Link>
      </div>

      <section className="cartao pilha">
        <h2>Como ligar</h2>
        <p>
          Na Meta, use o webhook <code>{webhook}</code>. O token de verificação é o valor de <code>META_VERIFY_TOKEN</code> do seu <code>.env</code>.
        </p>
        <p className="sutil">
          Passo a passo: <a href="https://github.com/viniciuscamp0s/open-crm/blob/main/docs/cadastro-meta.md">docs/cadastro-meta.md</a>.
        </p>
        {!ambienteCompleto && (
          <p className="aviso erro" role="alert">
            Defina META_APP_SECRET e META_VERIFY_TOKEN no ambiente e reinicie antes de receber cadastros.
          </p>
        )}
      </section>

      <section className="cartao pilha">
        <h2>Adicionar página</h2>
        <Formulario action={acaoCriarPagina} enviar="Adicionar página" limparAoSalvar mensagemOk="Página adicionada.">
          <div className="linha-form">
            <label>ID da página<input name="pageId" inputMode="numeric" pattern="[0-9]{5,30}" required /></label>
            <label>Nome<input name="nome" maxLength={120} required /></label>
          </div>
          <label>Token da página<input name="token" type="password" autoComplete="off" required /></label>
          <label>
            Funil e etapa (opcional)
            <select name="etapaId" defaultValue="">
              <option value="">Não criar negócio</option>
              {etapas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
            </select>
          </label>
        </Formulario>
      </section>

      {paginas.map((pagina) => (
        <section key={pagina.id} className="cartao pilha">
          <div className="cabecalho">
            <div><h2>{pagina.nome || pagina.page_id}</h2><p className="sutil">Página {pagina.page_id}</p></div>
            <strong>{pagina.ligado ? "Ligada" : "Desligada"}</strong>
          </div>
          <Formulario action={acaoLigarPagina} enviar={pagina.ligado ? "Desligar" : "Ligar"} mensagemOk="Situação salva.">
            <input type="hidden" name="id" value={pagina.id} />
            <input type="hidden" name="ligado" value={pagina.ligado ? "0" : "1"} />
          </Formulario>
          <Formulario action={acaoAtualizarPagina} mensagemOk="Configuração salva.">
            <input type="hidden" name="id" value={pagina.id} />
            <label>Nome<input name="nome" maxLength={120} defaultValue={pagina.nome ?? ""} /></label>
            <label>
              Funil e etapa
              <select name="etapaId" defaultValue={pagina.etapa_id ?? ""}>
                <option value="">Não criar negócio</option>
                {etapas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
              </select>
            </label>
            <label className="marcar"><input type="checkbox" name="abrir" defaultChecked={pagina.abrir} /> Abrir a conversa no WhatsApp</label>
            <p className="sutil">Marcadores: <code>{"{primeiro_nome}"}</code>, <code>{"{atendente}"}</code> e <code>{"{empresa}"}</code>.</p>
            {[0, 1, 2].map((i) => (
              <label key={i}>Mensagem {i + 1}<textarea name="abertura" rows={2} maxLength={600} defaultValue={pagina.abertura[i] ?? ABERTURA_PADRAO[i]} /></label>
            ))}
          </Formulario>
          <div className="linha-form">
            <Formulario action={acaoAssinarPagina} enviar="Assinar a página no app" mensagemOk="Página assinada."><input type="hidden" name="id" value={pagina.id} /></Formulario>
            <Formulario action={acaoTrocarToken} enviar="Trocar token" mensagemOk="Token trocado.">
              <input type="hidden" name="id" value={pagina.id} />
              <label>Novo token<input name="token" type="password" autoComplete="off" required /></label>
            </Formulario>
          </div>
          {pagina.freio_em && (
            <Formulario action={acaoSoltarFreio} enviar="Soltar freio" mensagemOk="Freio solto."><input type="hidden" name="id" value={pagina.id} /></Formulario>
          )}
          <Formulario action={acaoExcluirPagina} enviar="Excluir página"><input type="hidden" name="id" value={pagina.id} /></Formulario>
        </section>
      ))}

      <section className="cartao pilha">
        <h2>Últimos cadastros</h2>
        {cadastros.length === 0 ? <p className="sutil">Nenhum cadastro recebido.</p> : (
          <div className="tabela-rolagem"><table><thead><tr><th>Hora</th><th>Estado</th><th>Contato</th></tr></thead><tbody>
            {cadastros.map((c) => <tr key={c.id}>
              <td>{formatarDataHora(c.criadoNaMeta ?? c.tentativaEm ?? c.abertoEm, fuso())}</td>
              <td>{ESTADO[c.estado]}{c.motivo ? <div className="sutil">{c.motivo}</div> : null}</td>
              <td>{c.contatoId ? <Link href={`/contatos/${c.contatoId}`}>Abrir contato</Link> : "—"}</td>
            </tr>)}
          </tbody></table></div>
        )}
      </section>
    </div>
  );
}
