import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Formulario } from "@/app/_componentes/Formulario";
import { exigir } from "@/app/_dados";
import { esperaParaTela, LIMITES } from "@/lib/follow-up/textos";
import { pode } from "@/lib/papeis";
import { formatarTelefone } from "@/lib/telefone";
import { sessaoAtual } from "@/server/auth/sessao";
import { lerConfigFollowUpNaTela } from "@/server/follow-up/config";
import { acaoSalvarFollowUp } from "./actions";

export const metadata: Metadata = { title: "Follow-up" };

const LINHAS_EXTRAS = 2;

export default async function PaginaFollowUp() {
  const { ctx } = await sessaoAtual();
  if (!pode(ctx.papel, "configurar")) redirect("/painel");
  const c = exigir(await lerConfigFollowUpNaTela(ctx));
  const linhas = [
    ...c.passos.map((p) => ({ ...esperaParaTela(p.esperaMin), texto: p.texto })),
    ...Array.from({ length: Math.min(LINHAS_EXTRAS, LIMITES.passos - c.passos.length) }, () => ({
      espera: "",
      unidade: "horas" as const,
      texto: "",
    })),
  ];
  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>Follow-up</h1>
        <div className="botoes">
          <Link className="botao secundario" href="/config/whatsapp">
            WhatsApp
          </Link>
          <Link className="botao secundario" href="/config/sdr">
            Agente SDR
          </Link>
        </div>
      </div>
      <p className="sutil">
        Mensagens prontas, sem IA, para quem parou de responder. Cada espera conta a partir da mensagem anterior. Sai só
        de segunda a sexta das 08h às 18h e sábado das 09h às 12h (nunca domingo); fora disso, espera o próximo horário.
        Para sozinho quando o contato responde (aí segue o SDR), pede para sair, entra atendimento humano ou o negócio é
        ganho ou perdido. Use <code>{"{nome}"}</code> para o primeiro nome.
      </p>
      <p className="sutil">
        Agora: {c.contagem.cadencia} conversa(s) em andamento, {c.contagem.nutricao} na nutrição semanal,{" "}
        {c.contagem.parado} parada(s).
      </p>
      <Formulario action={acaoSalvarFollowUp} mensagemOk="Follow-up salvo.">
        <section className="cartao pilha">
          <label>
            <input type="checkbox" name="ligado" defaultChecked={c.ligado} /> Follow-up ligado
          </label>
          <div className="linha-form">
            <label>
              Modo
              <select name="modo" defaultValue={c.modo}>
                <option value="teste">Teste: só o número de teste recebe</option>
                <option value="real">Real: todos os contatos</option>
              </select>
            </label>
            <label>
              Número de teste (o seu)
              <input
                name="numeroTeste"
                defaultValue={c.numeroTeste ? formatarTelefone(c.numeroTeste) : ""}
                placeholder="(11) 98888-7777"
              />
            </label>
          </div>
        </section>
        <section className="cartao pilha">
          <h2>Passos</h2>
          <p className="sutil">Linha com texto vazio é ignorada. Até {LIMITES.passos} passos, de 5 minutos a 30 dias.</p>
          {linhas.map((l, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: as linhas são posicionais (passo 1, 2, 3...) e a lista só muda ao salvar
            <div key={i} className="linha-form">
              <label>
                Esperar
                <input name="espera" inputMode="decimal" defaultValue={l.espera} style={{ maxWidth: 90 }} />
              </label>
              <label>
                Unidade
                <select name="unidade" defaultValue={l.unidade}>
                  <option value="minutos">minutos</option>
                  <option value="horas">horas</option>
                  <option value="dias">dias</option>
                </select>
              </label>
              <label style={{ flex: 3 }}>
                Mensagem {i + 1}
                <textarea name="texto" id={`texto-${i + 1}`} rows={2} maxLength={LIMITES.texto} defaultValue={l.texto} />
              </label>
            </div>
          ))}
        </section>
        <section className="cartao pilha">
          <h2>Nutrição semanal</h2>
          <label>
            <input type="checkbox" name="nutricaoLigada" defaultChecked={c.nutricaoLigada} /> Depois do último passo, uma
            mensagem por semana até o contato responder ou pedir para sair
          </label>
          <label>
            Mensagens em rodízio (separe uma da outra com uma linha só com ---)
            <textarea name="nutricao" rows={8} defaultValue={c.nutricao.join("\n---\n")} />
          </label>
        </section>
      </Formulario>
    </div>
  );
}
