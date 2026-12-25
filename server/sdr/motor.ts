import "server-only";
import { diaNoFuso } from "@/lib/sdr/gasto";
import { conferirResposta } from "@/lib/sdr/conferencia";
import { conferirEstilo, limparPontuacao, ultimaPerguntaNossa } from "@/lib/sdr/estilo";
import { ehPerguntaAntesDeEncaminhar, pendencia } from "@/lib/sdr/perguntas";
import { perguntouPrazo } from "@/lib/sdr/prazo";
import {
  blocoDoCadastro,
  blocoDoContato,
  dadoDeTerceiro,
  historicoParaIA,
  LIMITE_HISTORICO,
  montarSistema,
} from "@/lib/sdr/prompt";
import { decifrar } from "@/server/cifra";
import { comEspaco, type Trx } from "@/server/db/contexto";
import type { ProvedorIA } from "@/server/db/tipos";
import { ErroDefinitivo } from "@/server/fila/fila";
import { fuso, reiniciarFollowUp } from "@/server/follow-up/estado";
import { log } from "@/server/log";
import { despachar, prepararSaida } from "@/server/whatsapp/envio";
import { type EstadoDaRodada, ferramentasDoSdr, passarParaHumano, SEM_DADO } from "./ferramentas";
import { conversar, ErroDoProvedor, type RespostaIA } from "./ia";
import { agendarSilencioDoPrazo } from "./prazo";

// Motor do SDR (docs/sdr.md): uma tarefa da fila por mensagem recebida. Nenhuma transação fica aberta
// enquanto a IA pensa. Passos:
//   1. lê tudo numa transação e confere se ainda é a vez dele (ligado, modo teste, pausa, humano, saída,
//      mensagem mais nova na fila, teto do dia);
//   2. chama o provedor (as ferramentas abrem as próprias transações curtas);
//   3. soma o gasto; confere preço e link contra a base (uma correção; se falhar de novo, vai para humano);
//   4. confere de novo se ainda é a vez dele e grava a saída; depois envia.

export type Desfecho =
  | "enviada"
  | "desligado"
  | "fora_do_teste"
  | "nao_e_a_vez"
  | "teto"
  | "sem_chave"
  | "sem_resposta"
  | "humano"
  | "conferencia"
  | "falha_no_envio";

type Contexto = {
  conversaId: string;
  contatoId: string;
  provedor: ProvedorIA;
  modelo: string;
  chaveCifrada: string | null;
  sistemaFixo: string;
  sistemaVariavel: string;
  fontes: string;
  turnos: ReturnType<typeof historicoParaIA>;
  perguntas: string[];
};

async function vezDoSdr(
  trx: Trx,
  workspaceId: string,
  mensagemId: string,
): Promise<{ ok: true; conversaId: string; contatoId: string; criadoEm: Date } | { ok: false; desfecho: Desfecho }> {
  const m = await trx
    .selectFrom("mensagens as m")
    .innerJoin("conversas as v", (j) => j.onRef("v.id", "=", "m.conversa_id").onRef("v.workspace_id", "=", "m.workspace_id"))
    .select(["m.conversa_id", "m.criado_em", "v.contato_id", "v.sdr_pausado", "v.humano_desde", "v.saiu_em"])
    .where("m.workspace_id", "=", workspaceId)
    .where("m.id", "=", mensagemId)
    .executeTakeFirst();
  if (!m || m.sdr_pausado || m.humano_desde || m.saiu_em) return { ok: false, desfecho: "nao_e_a_vez" };
  // Chegou outra mensagem do contato depois desta: a tarefa dela responde as duas de uma vez.
  const maisNova = await trx
    .selectFrom("mensagens")
    .select("id")
    .where("workspace_id", "=", workspaceId)
    .where("conversa_id", "=", m.conversa_id)
    .where("direcao", "=", "entrada")
    .where("criado_em", ">", m.criado_em)
    .limit(1)
    .executeTakeFirst();
  if (maisNova) return { ok: false, desfecho: "nao_e_a_vez" };
  // Alguém (pessoa ou SDR) já respondeu depois desta mensagem.
  const respondida = await trx
    .selectFrom("mensagens")
    .select("id")
    .where("workspace_id", "=", workspaceId)
    .where("conversa_id", "=", m.conversa_id)
    .where("direcao", "=", "saida")
    .where("autor", "in", ["sdr", "humano"])
    .where("criado_em", ">", m.criado_em)
    .limit(1)
    .executeTakeFirst();
  if (respondida) return { ok: false, desfecho: "nao_e_a_vez" };
  return { ok: true, conversaId: m.conversa_id, contatoId: m.contato_id, criadoEm: new Date(m.criado_em) };
}

async function carregar(
  workspaceId: string,
  mensagemId: string,
  agora: Date,
): Promise<{ ok: true; c: Contexto } | { ok: false; desfecho: Desfecho }> {
  return comEspaco({ workspaceId, userId: null }, async (trx) => {
    const config = await trx.selectFrom("sdr_config").selectAll().where("workspace_id", "=", workspaceId).executeTakeFirst();
    if (!config?.ligado) return { ok: false, desfecho: "desligado" };
    const vez = await vezDoSdr(trx, workspaceId, mensagemId);
    if (!vez.ok) return vez;

    const contato = await trx
      .selectFrom("contatos as c")
      .leftJoin("empresas as e", (j) => j.onRef("e.id", "=", "c.empresa_id").onRef("e.workspace_id", "=", "c.workspace_id"))
      .select(["c.nome", "c.telefone", "c.email", "e.nome as empresa"])
      .where("c.workspace_id", "=", workspaceId)
      .where("c.id", "=", vez.contatoId)
      .executeTakeFirstOrThrow();
    if (config.modo === "teste" && !(contato.telefone && config.numeros_teste.includes(contato.telefone))) {
      return { ok: false, desfecho: "fora_do_teste" };
    }
    const gasto = await trx
      .selectFrom("sdr_gasto")
      .select(["tokens_entrada", "tokens_saida"])
      .where("workspace_id", "=", workspaceId)
      .where("dia", "=", diaNoFuso(agora, fuso()))
      .executeTakeFirst();
    if (gasto && gasto.tokens_entrada + gasto.tokens_saida >= config.teto_tokens_dia) {
      log.aviso("sdr", "sdr_teto_atingido", { workspaceId, teto: config.teto_tokens_dia });
      return { ok: false, desfecho: "teto" };
    }

    const [espaco, base, negocios, historico, respostas, abertura] = await Promise.all([
      trx.selectFrom("workspaces").select("nome").where("id", "=", workspaceId).executeTakeFirstOrThrow(),
      trx
        .selectFrom("sdr_base")
        .select(["tipo", "titulo", "conteudo"])
        .where("workspace_id", "=", workspaceId)
        .orderBy("criado_em")
        .execute(),
      trx
        .selectFrom("negocios as n")
        .innerJoin("etapas as e", (j) => j.onRef("e.id", "=", "n.etapa_id").onRef("e.workspace_id", "=", "n.workspace_id"))
        .select(["n.titulo", "n.status", "e.nome as etapa"])
        .where("n.workspace_id", "=", workspaceId)
        .where("n.contato_id", "=", vez.contatoId)
        .limit(5)
        .execute(),
      trx
        .selectFrom("mensagens")
        .select(["autor", "tipo", "texto"])
        .where("workspace_id", "=", workspaceId)
        .where("conversa_id", "=", vez.conversaId)
        .where("status", "!=", "falhou")
        .orderBy("criado_em", "desc")
        .limit(LIMITE_HISTORICO)
        .execute(),
      trx
        .selectFrom("respostas_formulario")
        .select("pares")
        .where("workspace_id", "=", workspaceId)
        .where("contato_id", "=", vez.contatoId)
        .orderBy("recebido_em", "desc")
        .limit(1)
        .executeTakeFirst(),
      trx
        .selectFrom("meta_cadastros")
        .select("id")
        .where("workspace_id", "=", workspaceId)
        .where("contato_id", "=", vez.contatoId)
        .where("estado", "=", "aberto")
        .limit(1)
        .executeTakeFirst(),
    ]);
    const sistema = montarSistema({
      nomeAtendente: config.nome_atendente,
      nomeEmpresa: espaco.nome,
      promptEmpresa: config.prompt,
      base,
      perguntas: config.perguntas,
    });
    return {
      ok: true,
      c: {
        conversaId: vez.conversaId,
        contatoId: vez.contatoId,
        provedor: config.provedor,
        modelo: config.modelo,
        chaveCifrada: config.chave_cifrada,
        sistemaFixo: sistema.texto,
        sistemaVariavel: [blocoDoContato({ ...contato, negocios }), blocoDoCadastro(respostas?.pares ?? [], !!abertura)]
          .filter(Boolean)
          .join("\n\n"),
        fontes: [sistema.fontes, ...(respostas?.pares.map((p) => p.resposta) ?? [])].join("\n"),
        turnos: historicoParaIA(historico.reverse()),
        perguntas: config.perguntas,
      },
    };
  });
}

async function somarGasto(workspaceId: string, r: RespostaIA, agora: Date): Promise<void> {
  if (!r.chamadas) return;
  await comEspaco({ workspaceId, userId: null }, (trx) =>
    trx
      .insertInto("sdr_gasto")
      .values({
        workspace_id: workspaceId,
        dia: diaNoFuso(agora, fuso()),
        tokens_entrada: r.tokensEntrada,
        tokens_saida: r.tokensSaida,
        chamadas: r.chamadas,
      })
      .onConflict((oc) =>
        oc.columns(["workspace_id", "dia"]).doUpdateSet((eb) => ({
          tokens_entrada: eb("sdr_gasto.tokens_entrada", "+", r.tokensEntrada),
          tokens_saida: eb("sdr_gasto.tokens_saida", "+", r.tokensSaida),
          chamadas: eb("sdr_gasto.chamadas", "+", r.chamadas),
        })),
      )
      .execute(),
  );
}

export async function responder(workspaceId: string, mensagemId: string, relogio: () => Date = () => new Date()): Promise<Desfecho> {
  const carga = await carregar(workspaceId, mensagemId, relogio());
  if (!carga.ok) return carga.desfecho;
  const c = carga.c;
  if (!c.turnos.length) return "sem_resposta";
  if (!c.chaveCifrada) {
    log.aviso("sdr", "sdr_sem_chave", { workspaceId });
    return "sem_chave";
  }
  let chave: string;
  try {
    chave = decifrar(c.chaveCifrada);
  } catch {
    log.aviso("sdr", "sdr_sem_chave", { workspaceId, motivo: "chave_ilegivel" });
    return "sem_chave";
  }

  const nossos = c.turnos.filter((t) => t.papel === "atendente");
  const estado: EstadoDaRodada = {
    passouParaHumano: false,
    barrado: null,
    perguntas: c.perguntas,
    turnos: c.turnos,
  };
  // O contato está respondendo à pergunta do prazo: qualquer resposta libera o encaminhamento.
  const respondeuPrazo = perguntouPrazo(nossos.at(-1)?.texto ?? "");
  const ferramentas = ferramentasDoSdr(workspaceId, c.contatoId, c.conversaId, estado, relogio);
  const pedir = async (correcao: string) => {
    try {
      const r = await conversar(c.provedor, {
        modelo: c.modelo,
        chave,
        sistemaFixo: c.sistemaFixo,
        sistemaVariavel: correcao ? `${c.sistemaVariavel}\n\n${correcao}` : c.sistemaVariavel,
        turnos: c.turnos,
        ferramentas,
      });
      await somarGasto(workspaceId, r, relogio());
      return r;
    } catch (erro) {
      const e = erro instanceof ErroDoProvedor ? erro : new ErroDoProvedor(null, false);
      log.aviso("sdr", "sdr_provedor_falhou", { workspaceId, status: e.status, repetivel: e.repetivel });
      // Limite ou instabilidade: a fila tenta de novo. Chave errada ou pedido inválido: não adianta.
      if (e.repetivel) throw e;
      throw new ErroDefinitivo(e.message);
    }
  };

  let r = await pedir("");
  if (r.recusou) {
    await passarParaHumano(workspaceId, c.contatoId, c.conversaId, "O provedor de IA não quis responder esta conversa", relogio());
    return "humano";
  }
  const perguntaNossa = ultimaPerguntaNossa(c.turnos);
  const conferir = (t: string) => {
    const fontes = conferirResposta(t, c.fontes);
    const foraDaBase = fontes.ok ? [] : fontes.violacoes;
    const estilo = conferirEstilo(t, perguntaNossa);
    const erros = [
      ...(foraDaBase.length ? [`citou ${foraDaBase.join(", ")}, que não está nas instruções nem na base`] : []),
      ...estilo,
    ];
    return { erros, foraDaBase };
  };
  // Encaminhamento barrado: sai o texto exato, escrito por nós ou pela empresa (nada a conferir).
  const barrado = () => (estado.passouParaHumano ? null : estado.barrado);
  let texto = barrado() ?? (r.texto ? limparPontuacao(r.texto) : r.texto);
  if (texto && !barrado()) {
    const primeira = conferir(texto);
    if (primeira.erros.length) {
      r = await pedir(
        `# Correção obrigatória\nSua resposta anterior foi reprovada pela conferência: ${primeira.erros.join("; ")}. Escreva de novo, corrigindo isso. Se o contato precisa de um valor ou endereço que não está nas fontes, diga que a equipe vai confirmar.`,
      );
      texto = r.texto ? limparPontuacao(r.texto) : r.texto;
      const segunda = texto ? conferir(texto) : { erros: [], foraDaBase: [] };
      if (segunda.erros.length || r.recusou) {
        log.aviso("sdr", "sdr_conferencia_barrou", { workspaceId, erros: segunda.erros.length ? segunda.erros : primeira.erros });
        const motivo = segunda.foraDaBase.length
          ? `A resposta do SDR citava informação fora da base (${segunda.foraDaBase.join(", ")})`
          : `A resposta do SDR não passou na conferência (${(segunda.erros.length ? segunda.erros : primeira.erros).join("; ")})`;
        await passarParaHumano(workspaceId, c.contatoId, c.conversaId, motivo, relogio());
        return "conferencia";
      }
    }
  }
  texto = barrado() ?? texto; // a barreira também pode ter vindo na segunda tentativa
  // Resposta à pergunta do prazo encaminha, salvo se ainda falta pergunta da empresa ou algum dado.
  const falta =
    respondeuPrazo && !estado.passouParaHumano
      ? pendencia({ perguntas: c.perguntas, turnos: c.turnos, respondidas: [] })
      : null;
  if (falta?.tipo === "pergunta") texto = falta.texto;
  else if (respondeuPrazo && !estado.passouParaHumano) {
    const vez = await comEspaco({ workspaceId, userId: null }, (trx) => vezDoSdr(trx, workspaceId, mensagemId));
    if (!vez.ok) return "nao_e_a_vez";
    const fala = dadoDeTerceiro(c.turnos.at(-1)?.texto ?? "", 200);
    await passarParaHumano(workspaceId, c.contatoId, c.conversaId, `${falta ? `${SEM_DADO} ` : ""}Contato respondeu quando pretende começar: ${fala}`, relogio());
    estado.passouParaHumano = true;
  }
  if (!texto) return estado.passouParaHumano ? "humano" : "sem_resposta";

  const saida = await comEspaco({ workspaceId, userId: null }, async (trx) => {
    const vez = await vezDoSdr(trx, workspaceId, mensagemId);
    // passar_para_humano nesta rodada deixa a despedida sair, mesmo com a conversa já marcada como humana.
    if (!vez.ok && !estado.passouParaHumano) return null;
    const agora = relogio();
    const id = await prepararSaida(trx, workspaceId, c.conversaId, texto, "sdr", agora);
    if (!estado.passouParaHumano) {
      await reiniciarFollowUp(trx, workspaceId, c.conversaId, agora);
      if (ehPerguntaAntesDeEncaminhar(texto, c.perguntas)) await agendarSilencioDoPrazo(trx, workspaceId, c.conversaId, id, agora);
    }
    return id;
  });
  if (!saida) return "nao_e_a_vez";
  const envio = await despachar(workspaceId, saida);
  if (!envio.ok) return "falha_no_envio";
  return estado.passouParaHumano ? "humano" : "enviada";
}
