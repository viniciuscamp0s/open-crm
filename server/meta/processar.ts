import "server-only";
import { decidirAbertura, montarAbertura, proximaVaga } from "@/lib/meta/abertura";
import { lerCadastroMeta } from "@/lib/meta/cadastro";
import { lerLead, type LeadRecebido } from "@/lib/entrada";
import { decifrar } from "@/server/cifra";
import { comEspaco } from "@/server/db/contexto";
import { gravarLead } from "@/server/entrada/receber";
import { enfileirar } from "@/server/fila/fila";
import { reiniciarFollowUp } from "@/server/follow-up/estado";
import { log } from "@/server/log";
import { despachar, prepararSaida } from "@/server/whatsapp/envio";
import { whatsapp } from "@/server/whatsapp/evolution";
import { ErroGraph, lerLead as lerLeadGraph, lerPerguntas, type LeadGraph } from "./graph";
import { TIPO_META_CADASTRO } from "./receber";

const SEIS_HORAS = 6 * 60 * 60_000;

type Carga = {
  cadastroId: string;
  leadgenId: string;
  contatoId: string | null;
  tentativaEm: Date | null;
  pagina: { id: string; tokenCifrado: string; funilId: string | null; etapaId: string | null; origem: string; nome: string | null };
};

async function carregar(workspaceId: string, cadastroId: string): Promise<Carga | null> {
  return comEspaco({ workspaceId, userId: null }, async (trx) => {
    const l = await trx
      .selectFrom("meta_cadastros as c")
      .innerJoin("meta_paginas as p", (j) => j.onRef("p.id", "=", "c.pagina_id").onRef("p.workspace_id", "=", "c.workspace_id"))
      .select(["c.id", "c.leadgen_id", "c.contato_id", "c.tentativa_em", "c.estado", "p.id as pagina_id", "p.token_cifrado", "p.funil_id", "p.etapa_id", "p.origem", "p.nome"])
      .where("c.workspace_id", "=", workspaceId)
      .where("c.id", "=", cadastroId)
      .executeTakeFirst();
    if (!l || l.estado !== "pendente") return null;
    return {
      cadastroId: l.id,
      leadgenId: l.leadgen_id,
      contatoId: l.contato_id,
      tentativaEm: l.tentativa_em ? new Date(l.tentativa_em) : null,
      pagina: { id: l.pagina_id, tokenCifrado: l.token_cifrado, funilId: l.funil_id, etapaId: l.etapa_id, origem: l.origem, nome: l.nome },
    };
  });
}

async function marcar(
  workspaceId: string,
  cadastroId: string,
  estado: "sem_abertura" | "sem_whatsapp" | "atrasado" | "fora_do_teste" | "ja_em_conversa" | "freio" | "erro",
  motivo: string,
): Promise<void> {
  await comEspaco({ workspaceId, userId: null }, (trx) => trx.updateTable("meta_cadastros")
    .set({ estado, motivo: motivo.slice(0, 80) }).where("workspace_id", "=", workspaceId).where("id", "=", cadastroId)
    .where("estado", "=", "pendente").execute());
}

function leadSemContato(corpo: Record<string, string>, origem: string): LeadRecebido {
  const nome = corpo.full_name || [corpo.first_name, corpo.last_name].filter(Boolean).join(" ") || "Lead da Meta";
  return { nome: nome.slice(0, 200), telefone: null, email: null, empresa: corpo.company_name ?? null, mensagem: null, origem, utm: {} };
}

async function criarContato(workspaceId: string, carga: Carga): Promise<string | null> {
  let graph: LeadGraph;
  let perguntas: Record<string, string>;
  try {
    const token = decifrar(carga.pagina.tokenCifrado);
    graph = await lerLeadGraph(carga.leadgenId, token);
    perguntas = graph.form_id ? await lerPerguntas(graph.form_id, token) : {};
  } catch (erro) {
    if (erro instanceof ErroGraph && erro.repetivel) throw erro;
    await marcar(workspaceId, carga.cadastroId, "erro", erro instanceof ErroGraph && erro.codigo === 190 ? "token_invalido" : "cadastro_ilegivel");
    return null;
  }
  const criadoEm = new Date(graph.created_time);
  if (Number.isNaN(criadoEm.getTime())) {
    await marcar(workspaceId, carga.cadastroId, "erro", "cadastro_ilegivel");
    return null;
  }
  const cadastro = lerCadastroMeta(graph.field_data, perguntas);
  let lido = lerLead(cadastro.corpo);
  if (!lido.ok && lido.motivo === "telefone_invalido") {
    delete cadastro.corpo.phone_number;
    lido = lerLead(cadastro.corpo);
  }
  const lead = lido.ok ? { ...lido.lead, origem: lido.lead.origem ?? carga.pagina.origem } : leadSemContato(cadastro.corpo, carga.pagina.origem);
  return comEspaco({ workspaceId, userId: null }, async (trx) => {
    const atual = await trx.selectFrom("meta_cadastros").select(["estado", "contato_id"]).where("workspace_id", "=", workspaceId).where("id", "=", carga.cadastroId).executeTakeFirst();
    if (!atual || atual.estado !== "pendente") return null;
    if (atual.contato_id) return atual.contato_id;
    const gravado = await gravarLead(
      trx,
      workspaceId,
      { funilId: carga.pagina.funilId, etapaId: carga.pagina.etapaId, origem: carga.pagina.origem, rotulo: carga.pagina.nome ?? "Meta" },
      lead,
      { dados: { leadgen_id: carga.leadgenId, form_id: graph.form_id, origem: carga.pagina.origem } },
    );
    if (!gravado.contatoId) return null;
    if (cadastro.pares.length) await trx.insertInto("respostas_formulario").values({ workspace_id: workspaceId, contato_id: gravado.contatoId, pares: JSON.stringify(cadastro.pares), origem: carga.pagina.origem, recebido_em: criadoEm }).execute();
    await trx.updateTable("meta_cadastros").set({ contato_id: gravado.contatoId, criado_na_meta: criadoEm, form_id: graph.form_id }).where("workspace_id", "=", workspaceId).where("id", "=", carga.cadastroId).execute();
    return gravado.contatoId;
  });
}

async function contextoDaAbertura(workspaceId: string, cadastroId: string) {
  return comEspaco({ workspaceId, userId: null }, async (trx) => {
    const c = await trx
      .selectFrom("meta_cadastros as m")
      .innerJoin("meta_paginas as p", (j) => j.onRef("p.id", "=", "m.pagina_id").onRef("p.workspace_id", "=", "m.workspace_id"))
      .innerJoin("contatos as c", (j) => j.onRef("c.id", "=", "m.contato_id").onRef("c.workspace_id", "=", "m.workspace_id"))
      .innerJoin("workspaces as w", "w.id", "m.workspace_id")
      .leftJoin("canais_whatsapp as wa", "wa.workspace_id", "m.workspace_id")
      .leftJoin("sdr_config as s", "s.workspace_id", "m.workspace_id")
      .leftJoin("conversas as v", (j) => j.onRef("v.contato_id", "=", "c.id").onRef("v.workspace_id", "=", "c.workspace_id"))
      .select(["m.contato_id", "m.criado_na_meta", "p.ligado", "p.abrir", "p.freio_em", "p.ligado_desde", "p.abertura", "p.id as pagina_id", "c.nome", "c.telefone", "w.nome as empresa", "wa.estado as whatsapp_estado", "wa.instancia", "s.modo", "s.numeros_teste", "s.nome_atendente", "v.id as conversa_id", "v.humano_desde", "v.saiu_em"])
      .where("m.workspace_id", "=", workspaceId).where("m.id", "=", cadastroId).where("m.estado", "=", "pendente").executeTakeFirst();
    if (!c) return null;
    const temMensagem = c.conversa_id ? !!(await trx.selectFrom("mensagens").select("id").where("workspace_id", "=", workspaceId).where("conversa_id", "=", c.conversa_id).limit(1).executeTakeFirst()) : false;
    return { ...c, temMensagem };
  });
}

export async function processarCadastro(
  workspaceId: string,
  cadastroId: string,
  relogio: () => Date = () => new Date(),
  intervalo: () => number = () => 20_000 + Math.floor(Math.random() * 40_001),
  esperar: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<void> {
  let carga = await carregar(workspaceId, cadastroId);
  if (!carga) return;
  if (carga.tentativaEm) {
    await marcar(workspaceId, cadastroId, "erro", "envio_interrompido");
    return;
  }
  const contatoId = carga.contatoId ?? (await criarContato(workspaceId, carga));
  if (!contatoId) return;
  carga = (await carregar(workspaceId, cadastroId)) ?? carga;
  const c = await contextoDaAbertura(workspaceId, cadastroId);
  if (!c) return;
  if (!c.telefone) {
    await marcar(workspaceId, cadastroId, "sem_whatsapp", "telefone_ausente");
    return;
  }
  const agora = relogio();
  const criadoEm = c.criado_na_meta ? new Date(c.criado_na_meta) : agora;
  const decisao = decidirAbertura({ paginaLigada: c.ligado, abrir: c.abrir, freioEm: c.freio_em ? new Date(c.freio_em) : null, ligadoDesde: c.ligado_desde ? new Date(c.ligado_desde) : null, criadoEm, agora, whatsappConectado: c.whatsapp_estado === "conectado", saiu: !!c.saiu_em, humano: !!c.humano_desde, temMensagem: c.temMensagem, modoSdr: c.modo ?? "teste", numerosTeste: c.numeros_teste ?? [], telefone: c.telefone });
  if (!decisao.abrir) {
    await marcar(workspaceId, cadastroId, decisao.estado, decisao.motivo);
    return;
  }
  const tentativas = await comEspaco({ workspaceId, userId: null }, (trx) => trx.selectFrom("meta_cadastros").select("tentativa_em").where("workspace_id", "=", workspaceId).where("tentativa_em", ">", new Date(agora.getTime() - 24 * 60 * 60_000)).execute());
  const vaga = proximaVaga({ tentativas: tentativas.flatMap((t) => t.tentativa_em ? [new Date(t.tentativa_em)] : []), naoAntesDe: agora, agora, intervaloMs: intervalo });
  if (vaga) {
    if (vaga.getTime() > criadoEm.getTime() + SEIS_HORAS) await marcar(workspaceId, cadastroId, "atrasado", "ritmo_sem_vaga");
    else await enfileirar({ tipo: TIPO_META_CADASTRO, workspaceId, dados: { cadastroId }, executarEm: vaga, chaveUnica: `meta:${workspaceId}:${cadastroId}:${vaga.getTime()}`, maxTentativas: 5 });
    return;
  }
  const jid = await whatsapp().conferirNumero(c.instancia ?? "", c.telefone);
  if (!jid) {
    await marcar(workspaceId, cadastroId, "sem_whatsapp", "numero_sem_whatsapp");
    return;
  }
  const frases = montarAbertura(c.abertura, { primeiroNome: c.nome.trim().split(/\s+/)[0] ?? "", atendente: c.nome_atendente ?? "", empresa: c.empresa });
  const preparo = await comEspaco({ workspaceId, userId: null }, async (trx) => {
    const marcado = await trx.updateTable("meta_cadastros").set({ tentativa_em: agora }).where("workspace_id", "=", workspaceId).where("id", "=", cadastroId).where("estado", "=", "pendente").where("tentativa_em", "is", null).returning("id").executeTakeFirst();
    if (!marcado) return null;
    let conversa = await trx.selectFrom("conversas").select("id").where("workspace_id", "=", workspaceId).where("contato_id", "=", contatoId).executeTakeFirst();
    if (conversa) {
      const existente = await trx.selectFrom("mensagens").select("id").where("workspace_id", "=", workspaceId).where("conversa_id", "=", conversa.id).limit(1).executeTakeFirst();
      if (existente) {
        await trx.updateTable("meta_cadastros").set({ estado: "ja_em_conversa", motivo: "conversa_existente" }).where("workspace_id", "=", workspaceId).where("id", "=", cadastroId).execute();
        return [];
      }
    } else {
      // O número que o WhatsApp devolveu já é a conversa de outro contato: quem fala ali é essa conversa, nunca a abertura.
      const doNumero = await trx.selectFrom("conversas").select("id").where("workspace_id", "=", workspaceId).where("jid", "=", jid).executeTakeFirst();
      if (doNumero) {
        await trx.updateTable("meta_cadastros").set({ estado: "ja_em_conversa", motivo: "numero_em_outra_conversa" }).where("workspace_id", "=", workspaceId).where("id", "=", cadastroId).execute();
        return [];
      }
      conversa = await trx.insertInto("conversas").values({ workspace_id: workspaceId, contato_id: contatoId, jid }).returning("id").executeTakeFirstOrThrow();
    }
    const mensagens: string[] = [];
    for (const frase of frases) mensagens.push(await prepararSaida(trx, workspaceId, conversa.id, frase, "sdr", agora));
    await reiniciarFollowUp(trx, workspaceId, conversa.id, agora);
    return mensagens;
  });
  if (!preparo?.length) return;
  let tudoOk = true;
  for (let i = 0; i < preparo.length; i++) {
    if (i) await esperar(1_000 + Math.floor(Math.random() * 2_001));
    if (!(await despachar(workspaceId, preparo[i] ?? "")).ok) tudoOk = false;
  }
  await comEspaco({ workspaceId, userId: null }, async (trx) => {
    if (tudoOk) {
      await trx.updateTable("meta_cadastros").set({ estado: "aberto", motivo: null, aberto_em: relogio() }).where("workspace_id", "=", workspaceId).where("id", "=", cadastroId).execute();
      await trx.updateTable("meta_paginas").set({ falhas_seguidas: 0 }).where("workspace_id", "=", workspaceId).where("id", "=", c.pagina_id).execute();
      return;
    }
    await trx.updateTable("meta_cadastros").set({ estado: "erro", motivo: "envio_falhou" }).where("workspace_id", "=", workspaceId).where("id", "=", cadastroId).execute();
    const p = await trx.updateTable("meta_paginas").set((eb) => ({ falhas_seguidas: eb("falhas_seguidas", "+", 1) })).where("workspace_id", "=", workspaceId).where("id", "=", c.pagina_id).returning(["falhas_seguidas", "freio_em"]).executeTakeFirstOrThrow();
    if (p.falhas_seguidas >= 3 && !p.freio_em) {
      await trx.updateTable("meta_paginas").set({ freio_em: relogio() }).where("workspace_id", "=", workspaceId).where("id", "=", c.pagina_id).execute();
      log.aviso("meta", "meta_freio_ativado", { workspaceId, paginaId: c.pagina_id });
    }
  });
}
