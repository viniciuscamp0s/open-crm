import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/meta/webhook/route";
import { cifrar } from "@/server/cifra";
import type { Ctx } from "@/server/crm/base";
import { semearFunilPadrao } from "@/server/crm/funis";
import { comEspaco } from "@/server/db/contexto";
import { definirGraphParaTestes, ErroGraph, type ClienteGraph, type LeadGraph } from "@/server/meta/graph";
import { soltarFreio } from "@/server/meta/paginas";
import { processarCadastro } from "@/server/meta/processar";
import { receberNotificacao } from "@/server/meta/receber";
import { definirIAParaTestes, type PedidoIA } from "@/server/sdr/ia";
import { responder } from "@/server/sdr/motor";
import { registrarMensagem } from "@/server/whatsapp/entrada";
import { definirWhatsappParaTestes } from "@/server/whatsapp/evolution";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";
import { criarEspaco } from "../apoio/dados";
import { criarCanal, whatsappFalso } from "../apoio/whatsapp";

process.env.OPEN_CRM_CHAVE_CIFRA ??= "chave-de-cifra-dos-testes-com-32-caracteres-ou-mais";
const SEGREDO_META = "segredo-meta-de-teste";
const TOKEN_VERIFY = "token-verificacao-teste";
const AGORA = new Date("2026-12-17T12:00:00Z");
const TEL = "5511999990000";

describe("cadastro da Meta", () => {
  let banco: BancoDeTeste;
  let ws: string;
  let userId: string;
  let paginaId: string;
  let etapaId: string;
  let seq: number;
  let leads: Map<string, LeadGraph | Error>;
  let wa: ReturnType<typeof whatsappFalso>;
  let pedidos: PedidoIA[];
  const ctx = (): Ctx => ({ workspaceId: ws, userId, papel: "dono" });

  const graph = (): ClienteGraph => ({
    async lerLead(id) {
      const lead = leads.get(id);
      if (lead instanceof Error) throw lead;
      if (!lead) throw new ErroGraph(404, false);
      return lead;
    },
    async lerPerguntas() { return { budget: "Orçamento" }; },
    async assinarPagina() {},
    async conferirToken(pageId) { return { id: pageId, name: "Página teste" }; },
  });

  const notificar = async (p: { criado?: Date; telefone?: string | null; nome?: string; erro?: Error; pelaRota?: boolean } = {}) => {
    const leadgenId = String(10000 + ++seq);
    const criado = p.criado ?? new Date("2026-12-17T11:00:00Z");
    leads.set(
      leadgenId,
      p.erro ?? {
        id: leadgenId,
        created_time: criado.toISOString(),
        form_id: "22222",
        ad_id: "33333",
        field_data: [
          { name: "full_name", values: [p.nome ?? "Maria Teste"] },
          ...(p.telefone === null ? [] : [{ name: "phone_number", values: [p.telefone ?? TEL] }]),
          { name: "budget", values: ["entre_300_e_500"] },
        ],
      },
    );
    if (p.pelaRota) {
      const corpo = JSON.stringify({ object: "page", entry: [{ id: "12345", changes: [{ field: "leadgen", value: { page_id: "12345", leadgen_id: leadgenId, form_id: "22222", created_time: criado.getTime() / 1000 } }] }] });
      const assinatura = `sha256=${createHmac("sha256", SEGREDO_META).update(corpo).digest("hex")}`;
      expect((await POST(pedido(corpo, assinatura))).status).toBe(200);
    } else await receberNotificacao([{ pageId: "12345", leadgenId, formId: "22222", criadoEm: criado }]);
    return banco.db.selectFrom("meta_cadastros").select("id").where("leadgen_id", "=", leadgenId).executeTakeFirstOrThrow();
  };

  const processar = (id: string, agora = AGORA) => processarCadastro(ws, id, () => agora, () => 20_000, async () => {});

  const pedido = (corpo: string, assinatura?: string) => new Request("http://localhost/api/meta/webhook", {
    method: "POST",
    headers: assinatura ? { "x-hub-signature-256": assinatura } : {},
    body: corpo,
  });

  beforeEach(async () => {
    banco = await novoBanco();
    ({ workspaceId: ws, userId } = await criarEspaco(banco.db, "Loja Teste"));
    const funilId = await comEspaco({ workspaceId: ws, userId }, (trx) => semearFunilPadrao(trx, ws));
    etapaId = (await banco.db.selectFrom("etapas").select("id").where("funil_id", "=", funilId).orderBy("posicao").executeTakeFirstOrThrow()).id;
    paginaId = (await banco.db.insertInto("meta_paginas").values({
      workspace_id: ws, page_id: "12345", nome: "Anúncios", token_cifrado: cifrar("token-pagina"),
      funil_id: funilId, etapa_id: etapaId, ligado: true, ligado_desde: new Date("2026-12-17T09:00:00Z"),
      abertura: ["Oi {primeiro_nome}, aqui é {atendente}, da {empresa}.", "Recebi seu cadastro.", "Como posso ajudar?"],
    }).returning("id").executeTakeFirstOrThrow()).id;
    await criarCanal(banco.db, ws);
    await banco.db.insertInto("sdr_config").values({ workspace_id: ws, ligado: true, modo: "real", modelo: "llama-3.3-70b-versatile", nome_atendente: "Ana", chave_cifrada: cifrar("chave-falsa") }).execute();
    await banco.db.insertInto("follow_up_config").values({ workspace_id: ws, ligado: true, modo: "real", passos: JSON.stringify([{ esperaMin: 60, texto: "Volto depois" }]) }).execute();
    seq = 0;
    leads = new Map();
    wa = whatsappFalso();
    pedidos = [];
    definirGraphParaTestes(graph());
    definirWhatsappParaTestes(wa);
    definirIAParaTestes(async (p) => {
      pedidos.push(p);
      return { texto: "Continuando daqui.", tokensEntrada: 1, tokensSaida: 1, chamadas: 1, recusou: false };
    });
    process.env.META_APP_SECRET = SEGREDO_META;
    process.env.META_VERIFY_TOKEN = TOKEN_VERIFY;
  });

  afterEach(async () => {
    definirGraphParaTestes(null);
    definirWhatsappParaTestes(null);
    definirIAParaTestes(null);
    await banco.fechar();
  });

  it("recusa POST sem assinatura, assinatura errada, sha1 e falta de segredo", async () => {
    const corpo = JSON.stringify({ object: "page", entry: [] });
    expect((await POST(pedido(corpo))).status).toBe(401);
    expect((await POST(pedido(corpo, `sha256=${"0".repeat(64)}`))).status).toBe(401);
    expect((await POST(pedido(corpo, `sha1=${"0".repeat(64)}`))).status).toBe(401);
    delete process.env.META_APP_SECRET;
    expect((await POST(pedido(corpo))).status).toBe(503);
    expect(await banco.db.selectFrom("meta_cadastros").select("id").execute()).toEqual([]);
  });

  it("verifica o webhook pelo token e devolve o challenge em texto", async () => {
    const certo = new Request(`http://localhost/api/meta/webhook?hub.mode=subscribe&hub.verify_token=${TOKEN_VERIFY}&hub.challenge=123456`);
    expect(await (await GET(certo)).text()).toBe("123456");
    expect((await GET(new Request("http://localhost/api/meta/webhook?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=1"))).status).toBe(403);
  });

  it("cria contato, negócio, respostas, abertura e follow-up sem dado pessoal em meta_cadastros", async () => {
    const c = await notificar({ pelaRota: true });
    await processar(c.id);
    const contato = await banco.db.selectFrom("contatos").selectAll().executeTakeFirstOrThrow();
    expect([contato.nome, contato.telefone]).toEqual(["Maria Teste", TEL]);
    expect((await banco.db.selectFrom("negocios").select("etapa_id").executeTakeFirstOrThrow()).etapa_id).toBe(etapaId);
    expect((await banco.db.selectFrom("respostas_formulario").select("pares").executeTakeFirstOrThrow()).pares).toEqual([{ pergunta: "Orçamento", resposta: "entre 300 e 500" }]);
    expect((await banco.db.selectFrom("mensagens").select(["autor", "texto"]).orderBy("criado_em").execute()).map((m) => [m.autor, m.texto])).toEqual([
      ["sdr", "Oi Maria, aqui é Ana, da Loja Teste."], ["sdr", "Recebi seu cadastro."], ["sdr", "Como posso ajudar?"],
    ]);
    expect(wa.enviadas.map((e) => e.jid)).toEqual(Array(3).fill(`${TEL}@s.whatsapp.net`));
    expect((await banco.db.selectFrom("follow_ups").select("fase").executeTakeFirstOrThrow()).fase).toBe("cadencia");
    const linha = await banco.db.selectFrom("meta_cadastros").selectAll().executeTakeFirstOrThrow();
    expect(linha.estado).toBe("aberto");
    expect(JSON.stringify(linha)).not.toMatch(/Maria|5511999990000|entre 300/i);
  });

  it("deduplica a notificação e a repetição da tarefa", async () => {
    const c = await notificar();
    await receberNotificacao([{ pageId: "12345", leadgenId: "10001", formId: "22222", criadoEm: AGORA }]);
    await processar(c.id);
    await processar(c.id);
    expect(await banco.db.selectFrom("meta_cadastros").select("id").execute()).toHaveLength(1);
    expect(wa.enviadas).toHaveLength(3);
  });

  it("cadastro de 7 horas fica atrasado, mas cria o contato", async () => {
    const c = await notificar({ criado: new Date("2026-12-17T05:00:00Z") });
    await processar(c.id);
    expect((await banco.db.selectFrom("meta_cadastros").select("estado").executeTakeFirstOrThrow()).estado).toBe("atrasado");
    expect(await banco.db.selectFrom("contatos").select("id").execute()).toHaveLength(1);
    expect(wa.enviadas).toHaveLength(0);
  });

  it("modo teste barra telefone fora da lista", async () => {
    await banco.db.updateTable("sdr_config").set({ modo: "teste", numeros_teste: ["5511888880000"] }).execute();
    const c = await notificar();
    await processar(c.id);
    expect((await banco.db.selectFrom("meta_cadastros").select("estado").executeTakeFirstOrThrow()).estado).toBe("fora_do_teste");
    expect(wa.enviadas).toHaveLength(0);
  });

  it("não abre de novo uma conversa que já tem mensagem", async () => {
    const contato = await banco.db.insertInto("contatos").values({ workspace_id: ws, nome: "Maria", nome_busca: "maria", telefone: TEL }).returning("id").executeTakeFirstOrThrow();
    const conversa = await banco.db.insertInto("conversas").values({ workspace_id: ws, contato_id: contato.id, jid: `${TEL}@s.whatsapp.net` }).returning("id").executeTakeFirstOrThrow();
    await banco.db.insertInto("mensagens").values({ workspace_id: ws, conversa_id: conversa.id, direcao: "saida", autor: "humano", texto: "Oi", status: "enviada" }).execute();
    const c = await notificar();
    await processar(c.id);
    expect((await banco.db.selectFrom("meta_cadastros").select("estado").executeTakeFirstOrThrow()).estado).toBe("ja_em_conversa");
    expect(await banco.db.selectFrom("mensagens").select("id").execute()).toHaveLength(1);
  });

  it("número inexistente no WhatsApp fica sem_whatsapp", async () => {
    wa.numeroExiste = false;
    const c = await notificar();
    await processar(c.id);
    expect((await banco.db.selectFrom("meta_cadastros").select("estado").executeTakeFirstOrThrow()).estado).toBe("sem_whatsapp");
  });

  it("telefone inválido no formulário cria o contato sem telefone e não abre", async () => {
    const c = await notificar({ telefone: "123" });
    await processar(c.id);
    const linha = await banco.db.selectFrom("meta_cadastros").select(["estado", "contato_id"]).where("id", "=", c.id).executeTakeFirstOrThrow();
    expect(linha.estado).toBe("sem_whatsapp");
    const contato = await banco.db.selectFrom("contatos").select(["nome", "telefone"]).where("id", "=", linha.contato_id ?? "").executeTakeFirstOrThrow();
    expect(contato).toEqual({ nome: "Maria Teste", telefone: null });
    expect(await banco.db.selectFrom("mensagens").select("id").execute()).toHaveLength(0);
  });

  it("três falhas ativam o freio; o quarto para e soltar permite nova abertura", async () => {
    wa.falhar = true;
    const freio = async () => (await banco.db.selectFrom("meta_paginas").select("freio_em").executeTakeFirstOrThrow()).freio_em;
    for (let i = 0; i < 3; i++) {
      await processar((await notificar({ telefone: `55119999900${i + 1}` })).id, new Date(AGORA.getTime() + i * 60_000));
      if (i < 2) expect(await freio()).toBeNull();
    }
    expect((await banco.db.selectFrom("meta_paginas").select("freio_em").executeTakeFirstOrThrow()).freio_em).not.toBeNull();
    const quarto = await notificar({ telefone: "5511999990004" });
    await processar(quarto.id, new Date(AGORA.getTime() + 3 * 60_000));
    expect((await banco.db.selectFrom("meta_cadastros").select("estado").where("id", "=", quarto.id).executeTakeFirstOrThrow()).estado).toBe("freio");
    expect((await soltarFreio(ctx(), paginaId)).ok).toBe(true);
    wa.falhar = false;
    const quinto = await notificar({ telefone: "5511999990005" });
    await processar(quinto.id, new Date(AGORA.getTime() + 4 * 60_000));
    expect((await banco.db.selectFrom("meta_cadastros").select("estado").where("id", "=", quinto.id).executeTakeFirstOrThrow()).estado).toBe("aberto");
  });

  it("page_id de um espaço nunca grava cadastro no outro", async () => {
    const outro = await criarEspaco(banco.db, "Outro");
    await receberNotificacao([{ pageId: "12345", leadgenId: "99999", formId: "22222", criadoEm: AGORA }]);
    const linhas = await banco.db.selectFrom("meta_cadastros").select("workspace_id").execute();
    expect(linhas.map((l) => l.workspace_id)).toEqual([ws]);
    expect(linhas.some((l) => l.workspace_id === outro.workspaceId)).toBe(false);
  });

  it("token 190 termina sem repetir e limite 429 volta para a fila", async () => {
    const invalido = await notificar({ erro: new ErroGraph(400, false, 190) });
    await processar(invalido.id);
    expect(await banco.db.selectFrom("meta_cadastros").select(["estado", "motivo"]).where("id", "=", invalido.id).executeTakeFirst()).toMatchObject({ estado: "erro", motivo: "token_invalido" });
    const limite = await notificar({ erro: new ErroGraph(429, true, 4) });
    await expect(processar(limite.id)).rejects.toMatchObject({ repetivel: true });
  });

  it("SDR recebe cadastro só na parte variável e nas fontes da conversa", async () => {
    const c = await notificar();
    await processar(c.id);
    const conversa = await banco.db.selectFrom("conversas").select(["id", "jid"]).executeTakeFirstOrThrow();
    await registrarMensagem(ws, { idExterno: "ENTRADA-META", jid: conversa.jid, telefone: TEL, deMim: false, tipo: "texto", texto: "Quero continuar", nome: "Maria" });
    const entrada = await banco.db.selectFrom("mensagens").select("id").where("id_externo", "=", "ENTRADA-META").executeTakeFirstOrThrow();
    await responder(ws, entrada.id, () => new Date("2026-12-17T12:05:10Z"));
    expect(pedidos[0]?.sistemaVariavel).toContain("# CADASTRO DO FORMULÁRIO");
    expect(pedidos[0]?.sistemaVariavel).toContain("Não se apresente de novo");
    expect(pedidos[0]?.sistemaFixo).not.toContain("entre 300 e 500");
  });

  it("logs dos caminhos novos não expõem nome, telefone nem resposta", async () => {
    const escrita = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    wa.falhar = true;
    await processar((await notificar({ nome: "Nome Sigiloso" })).id);
    const log = escrita.mock.calls.map((c) => String(c[0])).join("\n");
    expect(log).not.toMatch(/Nome Sigiloso|5511999990000|entre 300/i);
    escrita.mockRestore();
  });
});
