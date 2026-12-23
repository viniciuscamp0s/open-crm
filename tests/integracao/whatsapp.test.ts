import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/whatsapp/webhook/[instancia]/route";
import type { Ctx } from "@/server/crm/base";
import { abrirConversa, controlarConversa, enviarComoEquipe, listarConversas } from "@/server/whatsapp/conversas";
import { conectarWhatsapp } from "@/server/whatsapp/canal";
import { definirWhatsappParaTestes } from "@/server/whatsapp/evolution";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";
import { criarEspaco } from "../apoio/dados";
import { corpoMensagem, criarCanal, pedidoWebhook, SEGREDO, whatsappFalso } from "../apoio/whatsapp";

process.env.OPEN_CRM_CHAVE_CIFRA ??= "chave-de-cifra-dos-testes-com-32-caracteres-ou-mais";

const PESSOA = "5511988887777@s.whatsapp.net";

describe("WhatsApp: webhook e caixa de entrada", () => {
  let banco: BancoDeTeste;
  let ctx: Ctx;
  let instancia: string;
  let wa: ReturnType<typeof whatsappFalso>;
  const chamar = (corpo: unknown, segredo: string | null = SEGREDO, inst = instancia) =>
    POST(pedidoWebhook(inst, corpo, segredo), { params: Promise.resolve({ instancia: inst }) });
  const contar = async (tabela: "mensagens" | "conversas" | "contatos") =>
    Number((await banco.db.selectFrom(tabela).select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n);
  const tarefasSdr = async () =>
    banco.db.selectFrom("fila_tarefas").selectAll().where("tipo", "=", "sdr.responder").execute();

  beforeEach(async () => {
    banco = await novoBanco();
    const e = await criarEspaco(banco.db, "Loja");
    ctx = { workspaceId: e.workspaceId, userId: e.userId, papel: "dono" };
    instancia = await criarCanal(banco.db, e.workspaceId);
    wa = whatsappFalso();
    definirWhatsappParaTestes(wa);
  });
  afterEach(async () => {
    definirWhatsappParaTestes(null);
    await banco.fechar();
  });

  it("recusa sem segredo, com segredo errado e instância desconhecida (401); aceita com o segredo certo", async () => {
    const corpo = corpoMensagem({ id: "M1", jid: PESSOA });
    expect((await chamar(corpo, null)).status).toBe(401);
    expect((await chamar(corpo, "errado")).status).toBe(401);
    expect((await chamar(corpo, SEGREDO, "oc-nao-existe")).status).toBe(401);
    expect((await chamar(corpo, SEGREDO, "../../etc")).status).toBe(401);
    expect(await contar("mensagens")).toBe(0);
    expect((await chamar(corpo)).status).toBe(200);
    expect(await contar("mensagens")).toBe(1);
  });

  it("o segredo de um espaço não abre a instância de outro", async () => {
    const outro = await criarEspaco(banco.db, "Vizinho");
    await banco.db
      .insertInto("canais_whatsapp")
      .values({ workspace_id: outro.workspaceId, instancia: "oc-vizinho", segredo_webhook_hash: "f".repeat(64) })
      .execute();
    expect((await chamar(corpoMensagem({ id: "M1", jid: PESSOA }), SEGREDO, "oc-vizinho")).status).toBe(401);
  });

  it("idempotência: a mesma mensagem entregue duas vezes grava uma vez e pede uma resposta só ao SDR", async () => {
    const corpo = corpoMensagem({ id: "DUPLICADA", jid: PESSOA });
    expect((await chamar(corpo)).status).toBe(200);
    expect((await chamar(corpo)).status).toBe(200);
    expect(await contar("mensagens")).toBe(1);
    expect(await contar("contatos")).toBe(1);
    expect(await tarefasSdr()).toHaveLength(1);
    const contato = await banco.db.selectFrom("contatos").selectAll().executeTakeFirstOrThrow();
    expect([contato.nome, contato.telefone, contato.origem]).toEqual(["Maria Souza", "5511988887777", "whatsapp"]);
  });

  it("grupo, status, lista e canal não criam contato, conversa nem tarefa", async () => {
    for (const [i, jid] of ["120363000000000000@g.us", "status@broadcast", "1234567@broadcast", "1203631@newsletter"].entries()) {
      expect((await chamar(corpoMensagem({ id: `G${i}`, jid }))).status).toBe(200);
    }
    expect([await contar("contatos"), await contar("conversas"), await contar("mensagens")]).toEqual([0, 0, 0]);
    expect(await tarefasSdr()).toHaveLength(0);
  });

  it("@lid sem número cria contato sem telefone; com o número junto, liga ao contato certo", async () => {
    await chamar(corpoMensagem({ id: "L1", jid: "998877665544332@lid", nome: "Anônimo" }));
    const semNumero = await banco.db.selectFrom("contatos").selectAll().where("nome", "=", "Anônimo").executeTakeFirstOrThrow();
    expect(semNumero.telefone).toBeNull();

    // Outro contato chega primeiro como lid com o número real, depois pelo número: é a mesma conversa,
    // e o endereço de envio passa a ser o número.
    await chamar(corpoMensagem({ id: "L2", jid: "111122223333444@lid", alt: "5521977776666@s.whatsapp.net", nome: "Bia" }));
    await chamar(corpoMensagem({ id: "L3", jid: "5521977776666@s.whatsapp.net", nome: "Bia" }));
    const bia = await banco.db.selectFrom("contatos").selectAll().where("nome", "=", "Bia").execute();
    expect(bia).toHaveLength(1);
    expect(bia[0]?.telefone).toBe("5521977776666");
    const conversa = await banco.db
      .selectFrom("conversas")
      .selectAll()
      .where("contato_id", "=", bia[0]?.id ?? "")
      .executeTakeFirstOrThrow();
    expect(conversa.jid).toBe("5521977776666@s.whatsapp.net");
  });

  it("corpo acima de 1 MB recebe 413; JSON quebrado 400; connection.update grava o estado", async () => {
    const grande = corpoMensagem({ id: "X", jid: PESSOA, texto: "a".repeat(1_100_000) });
    expect((await chamar(grande)).status).toBe(413);
    const quebrado = new Request(`http://localhost/api/whatsapp/webhook/${instancia}`, {
      method: "POST",
      headers: { "x-open-crm-webhook": SEGREDO },
      body: "{nao e json",
    });
    expect((await POST(quebrado, { params: Promise.resolve({ instancia }) })).status).toBe(400);
    await chamar({ event: "CONNECTION_UPDATE", data: { state: "close" } });
    const canal = await banco.db.selectFrom("canais_whatsapp").selectAll().executeTakeFirstOrThrow();
    expect(canal.estado).toBe("desconectado");
  });

  it("caixa de entrada: lista, abre (zera não lidas), equipe envia e o eco do envio não duplica", async () => {
    await chamar(corpoMensagem({ id: "M1", jid: PESSOA }));
    await chamar(corpoMensagem({ id: "M2", jid: PESSOA, texto: "alguém aí?" }));
    const lista = await listarConversas(ctx);
    expect(lista.ok && lista.data.itens[0]?.naoLidas).toBe(2);
    const conversaId = lista.ok ? (lista.data.itens[0]?.id ?? "") : "";
    const aberta = await abrirConversa(ctx, conversaId);
    expect(aberta.ok && aberta.data.mensagens.map((m) => m.texto)).toEqual(["Oi, quero saber mais", "alguém aí?"]);
    const depois = await listarConversas(ctx, { busca: "maria" });
    expect(depois.ok && depois.data.itens[0]?.naoLidas).toBe(0);

    const envio = await enviarComoEquipe(ctx, { conversaId, texto: "Oi, Maria! Sou da loja." });
    expect(envio.ok && envio.data.enviada).toBe(true);
    expect(wa.enviadas).toEqual([{ instancia, jid: PESSOA, texto: "Oi, Maria! Sou da loja." }]);
    // A Evolution avisa o mesmo envio pelo webhook (fromMe, com o id que devolveu).
    await chamar(corpoMensagem({ id: "SAIDA1", jid: PESSOA, deMim: true, texto: "Oi, Maria! Sou da loja." }));
    const final = await abrirConversa(ctx, conversaId);
    expect(final.ok && final.data.mensagens).toHaveLength(3);
    expect(final.ok && final.data.mensagens.at(-1)).toMatchObject({ autor: "humano", status: "enviada" });
    expect(final.ok && final.data.humano).toBe(false); // SDR desligado: ninguém "assumiu" nada
  });

  it("com o SDR ligado, a equipe escrevendo pelo celular assume a conversa e o SDR não responde mais", async () => {
    await banco.db
      .insertInto("sdr_config")
      .values({ workspace_id: ctx.workspaceId, ligado: true, modo: "real", modelo: "claude-opus-5-5" })
      .execute();
    await chamar(corpoMensagem({ id: "M1", jid: PESSOA }));
    await chamar(corpoMensagem({ id: "CELULAR1", jid: PESSOA, deMim: true, texto: "Oi! Aqui é o João da loja." }));
    const conversa = await banco.db.selectFrom("conversas").selectAll().executeTakeFirstOrThrow();
    expect(conversa.humano_desde).not.toBeNull();
    await chamar(corpoMensagem({ id: "M2", jid: PESSOA, texto: "legal" }));
    expect(await tarefasSdr()).toHaveLength(1); // só a da primeira mensagem, de antes da equipe assumir

    expect((await controlarConversa(ctx, { conversaId: conversa.id, acao: "devolver" })).ok).toBe(true);
    await chamar(corpoMensagem({ id: "M3", jid: PESSOA, texto: "e então?" }));
    expect(await tarefasSdr()).toHaveLength(2);
  });

  it("quem pede para sair não recebe mais nada automático; voltar a escrever retoma", async () => {
    await chamar(corpoMensagem({ id: "M1", jid: PESSOA }));
    await chamar(corpoMensagem({ id: "M2", jid: PESSOA, texto: "SAIR" }));
    const conversa = await banco.db.selectFrom("conversas").selectAll().executeTakeFirstOrThrow();
    expect(conversa.saiu_em).not.toBeNull();
    expect(await tarefasSdr()).toHaveLength(1);
    await chamar(corpoMensagem({ id: "M3", jid: PESSOA, texto: "mudei de ideia, quero saber o preço" }));
    const depois = await banco.db.selectFrom("conversas").selectAll().executeTakeFirstOrThrow();
    expect(depois.saiu_em).toBeNull();
    expect(await tarefasSdr()).toHaveLength(2);
  });

  it("conectar: QR ou código de pareamento, webhook com segredo novo (só o hash fica no banco)", async () => {
    const antes = await banco.db.selectFrom("canais_whatsapp").select("segredo_webhook_hash").executeTakeFirstOrThrow();
    const qr = await conectarWhatsapp(ctx, { modo: "qr" });
    expect(qr).toEqual({ ok: true, data: { qr: "data:image/png;base64,AAAA", codigo: null } });
    const codigo = await conectarWhatsapp(ctx, { modo: "codigo", numero: "(11) 90000-0000" });
    expect(codigo.ok && codigo.data.codigo).toBe("ABCD-1234");
    const depois = await banco.db.selectFrom("canais_whatsapp").select("segredo_webhook_hash").executeTakeFirstOrThrow();
    expect(depois.segredo_webhook_hash).not.toBe(antes.segredo_webhook_hash);
    // O segredo velho deixa de valer.
    expect((await chamar(corpoMensagem({ id: "M1", jid: PESSOA }))).status).toBe(401);
    expect((await conectarWhatsapp(ctx, { modo: "codigo", numero: "123" })).ok).toBe(false);
    const membro = { ...ctx, papel: "membro" as const };
    expect(await conectarWhatsapp(membro, { modo: "qr" })).toMatchObject({ ok: false, error: { code: "sem_permissao" } });
  });
});
