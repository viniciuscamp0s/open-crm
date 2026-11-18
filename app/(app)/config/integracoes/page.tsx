import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/app/_componentes/Formulario";
import { exigir } from "@/app/_dados";
import { FUSO_PADRAO, formatarDataHora } from "@/lib/agenda";
import { EVENTOS, ROTULO_DO_EVENTO } from "@/lib/automacoes/eventos";
import { pode } from "@/lib/papeis";
import { listarChaves } from "@/server/api/chaves";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarFunis } from "@/server/crm/funis";
import { listarLinks } from "@/server/entrada/links";
import { listarWebhooks } from "@/server/webhooks/config";
import {
  acaoCriarChave,
  acaoCriarLink,
  acaoCriarWebhook,
  acaoExcluirLink,
  acaoExcluirWebhook,
  acaoLigarLink,
  acaoLigarWebhook,
  acaoReenviar,
  acaoRevogarChave,
} from "./actions";
import { CriarComSegredo } from "./Segredo";

export const metadata: Metadata = { title: "Integrações" };

function Botao({ action, campos, rotulo, secundario = true }: { action: (d: FormData) => Promise<void>; campos: Record<string, string>; rotulo: string; secundario?: boolean }) {
  return (
    <form action={action}>
      {Object.entries(campos).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button type="submit" className={secundario ? "botao secundario" : "botao"}>
        {rotulo}
      </button>
    </form>
  );
}

export default async function PaginaIntegracoes() {
  const { ctx } = await sessaoAtual();
  if (!pode(ctx.papel, "configurar")) redirect("/painel");
  const chaves = exigir(await listarChaves(ctx));
  const webhooks = exigir(await listarWebhooks(ctx));
  const links = exigir(await listarLinks(ctx));
  const funis = exigir(await listarFunis(ctx));
  const fuso = process.env.OPEN_CRM_FUSO || FUSO_PADRAO;
  const base = process.env.APP_URL || "http://localhost:3000";
  const quando = (d: Date | string | null) => (d ? formatarDataHora(d, fuso) : "nunca");

  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>Integrações</h1>
        <div className="botoes">
          <Link className="botao secundario" href="/config/automacoes">
            Automações
          </Link>
        </div>
      </div>
      <p className="sutil">
        Ligue o CRM a outros sistemas (site, n8n, Zapier, Make). Referência completa da API, dos eventos e da assinatura
        dos webhooks no arquivo docs/api.md do projeto.
      </p>

      <section className="cartao pilha">
        <h2>Link de entrada de lead</h2>
        <p className="sutil">
          Endereço para onde o formulário do seu site, o n8n ou o Zapier mandam o lead (nome, telefone, e-mail). O CRM
          acha o contato pelo telefone ou e-mail (ou cria) e, se você escolher uma etapa, cria o negócio nela.
        </p>
        {links.map((l) => {
          const url = `${base}/api/entrada/${l.token}`;
          return (
            <details key={l.id}>
              <summary>
                {l.nome} · {l.ativo ? "ativo" : "desligado"} · {l.recebidos} lead(s), último {quando(l.ultimo_em)}
              </summary>
              <div className="pilha">
                <code className="copiavel">{url}</code>
                <p className="sutil">Formulário HTML pronto para o seu site:</p>
                <pre className="copiavel">{`<form action="${url}" method="post">
  <input name="nome" placeholder="Seu nome" required>
  <input name="telefone" placeholder="WhatsApp com DDD">
  <input name="email" type="email" placeholder="E-mail">
  <input name="_site" style="display:none" tabindex="-1" autocomplete="off">
  <button type="submit">Quero falar com vocês</button>
</form>`}</pre>
                <div className="botoes">
                  <Botao action={acaoLigarLink} campos={{ id: l.id, ativo: l.ativo ? "0" : "1" }} rotulo={l.ativo ? "Desligar" : "Ligar"} />
                  <Botao action={acaoExcluirLink} campos={{ id: l.id }} rotulo="Excluir" />
                </div>
              </div>
            </details>
          );
        })}
        <Formulario action={acaoCriarLink} enviar="Criar link" mensagemOk="Link criado. Abra-o na lista acima." limparAoSalvar>
          <div className="linha-form">
            <label>
              Nome
              <input name="nome" maxLength={80} required placeholder="Formulário do site" />
            </label>
            <label>
              Origem do contato
              <input name="origem" maxLength={100} placeholder="site" />
            </label>
            <label>
              Criar negócio na etapa
              <select name="etapaId" defaultValue="">
                <option value="">Não criar negócio</option>
                {funis.flatMap((f) =>
                  f.etapas.map((e) => (
                    <option key={e.id} value={e.id}>
                      {f.nome} › {e.nome}
                    </option>
                  )),
                )}
              </select>
            </label>
            <label>
              Página de obrigado (opcional)
              <input name="urlObrigado" type="url" maxLength={2000} placeholder="https://seusite.com.br/obrigado" />
            </label>
          </div>
        </Formulario>
      </section>

      <section className="cartao pilha">
        <h2>Webhooks de saída</h2>
        <p className="sutil">
          O CRM avisa um endereço seu quando algo acontece. Cada aviso é assinado (cabeçalho X-OpenCRM-Assinatura), tenta
          de novo por algumas horas se o seu sistema estiver fora, e o webhook desliga sozinho depois de 20 avisos
          perdidos seguidos. Endereço da rede interna é recusado.
        </p>
        {webhooks.map((w) => (
          <details key={w.id}>
            <summary>
              {w.nome} · {w.ativo ? "ativo" : `desligado${w.desativado_motivo ? ` (${w.desativado_motivo})` : ""}`} · {w.url}
            </summary>
            <div className="pilha">
              <p className="sutil">Eventos: {w.eventos.map((e) => ROTULO_DO_EVENTO[e as keyof typeof ROTULO_DO_EVENTO] ?? e).join(", ")}</p>
              <div className="botoes">
                <Botao action={acaoLigarWebhook} campos={{ id: w.id, ativo: w.ativo ? "0" : "1" }} rotulo={w.ativo ? "Desligar" : "Ligar"} />
                <Botao action={acaoExcluirWebhook} campos={{ id: w.id }} rotulo="Excluir" />
              </div>
              {w.entregas.length > 0 && (
                <div className="tabela-rolagem">
                  <table>
                    <thead>
                      <tr>
                        <th>Quando</th>
                        <th>Evento</th>
                        <th>Situação</th>
                        <th>Tentativas</th>
                        <th>Última resposta</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {w.entregas.map((e) => (
                        <tr key={e.id}>
                          <td>{quando(e.criado_em)}</td>
                          <td>{e.evento_tipo}</td>
                          <td>{e.status}</td>
                          <td>{e.tentativas}</td>
                          <td>{e.ultimo_http ?? e.ultimo_erro ?? ""}</td>
                          <td>{e.status === "falhou" && <Botao action={acaoReenviar} campos={{ id: e.id }} rotulo="Reenviar" />}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </details>
        ))}
        <CriarComSegredo
          action={acaoCriarWebhook}
          campo="segredo"
          enviar="Criar webhook"
          aviso="Segredo de assinatura (aparece só agora; guarde no sistema que recebe para conferir cada aviso):"
        >
          <div className="linha-form">
            <label>
              Nome
              <input name="nome" maxLength={80} required placeholder="n8n" />
            </label>
            <label>
              Endereço (https)
              <input name="url" type="url" maxLength={2000} required placeholder="https://n8n.seudominio.com/webhook/..." />
            </label>
          </div>
          <fieldset>
            <legend>Eventos</legend>
            {EVENTOS.map((e) => (
              <label key={e}>
                <input type="checkbox" name="eventos" value={e} /> {ROTULO_DO_EVENTO[e]} <code>{e}</code>
              </label>
            ))}
          </fieldset>
        </CriarComSegredo>
      </section>

      <section className="cartao pilha">
        <h2>Chaves da API</h2>
        <p className="sutil">
          Para outro sistema ler e criar contatos, negócios e tarefas neste espaço. A chave age como um membro da equipe
          (trabalha no CRM, não configura). Ela aparece uma vez só; no banco fica só uma impressão dela.
        </p>
        {chaves.length > 0 && (
          <div className="tabela-rolagem">
            <table>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>Começo da chave</th>
                  <th>Último uso</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {chaves.map((c) => (
                  <tr key={c.id}>
                    <td>{c.nome}</td>
                    <td>
                      <code>ocrm_{c.prefixo}_…</code>
                    </td>
                    <td>{c.revogada_em ? `revogada em ${quando(c.revogada_em)}` : quando(c.ultimo_uso_em)}</td>
                    <td>{!c.revogada_em && <Botao action={acaoRevogarChave} campos={{ id: c.id }} rotulo="Revogar" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <CriarComSegredo action={acaoCriarChave} campo="chave" enviar="Criar chave" aviso="Sua chave (aparece só agora; copie e guarde):">
          <label>
            Nome
            <input name="nome" maxLength={80} required placeholder="n8n, site, Zapier" />
          </label>
        </CriarComSegredo>
      </section>
    </div>
  );
}
