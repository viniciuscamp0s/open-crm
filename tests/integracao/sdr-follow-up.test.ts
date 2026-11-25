import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cifrar } from "@/server/cifra";
import { ErroDefinitivo, processarFila } from "@/server/fila/fila";
import { executarToque } from "@/server/follow-up/motor";
import { definirIAParaTestes, ErroDoProvedor, type PedidoIA, type RespostaIA } from "@/server/sdr/ia";
import { responder } from "@/server/sdr/motor";
import { registrarTarefasAgendadas } from "@/server/tarefas-agendadas";
import { registrarMensagem } from "@/server/whatsapp/entrada";
import { definirWhatsappParaTestes } from "@/server/whatsapp/evolution";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";
import { criarEspaco } from "../apoio/dados";
import { criarCanal, whatsappFalso } from "../apoio/whatsapp";

process.env.OPEN_CRM_CHAVE_CIFRA ??= "chave-de-cifra-dos-testes-com-32-caracteres-ou-mais";

const br = (iso: string) => new Date(`${iso}-03:00`);
const TEL = "5511988887777";
const JID = `${TEL}@s.whatsapp.net`;
const resposta = (texto: string | null, extra: Partial<RespostaIA> = {}): RespostaIA => ({
  texto,
  tokensEntrada: 1000,
  tokensSaida: 100,
  chamadas: 1,
  recusou: false,
  ...extra,
});

describe("SDR e follow-up", () => {
  let banco: BancoDeTeste;
  let ws: string;
  let wa: ReturnType<typeof whatsappFalso>;
  let pedidos: PedidoIA[];
  let respostas: Array<RespostaIA | Error | ((p: PedidoIA) => Promise<RespostaIA>)>;
  let seq = 0;

  const receber = async (texto: string, quando: Date, jid = JID) => {
    const r = await registrarMensagem(
      ws,
      { idExterno: `E${++seq}`, deMim: false, jid, telefone: jid.split("@")[0] ?? null, nome: "Maria Souza", tipo: "texto", texto },
      quando,
    );
    const m = await banco.db
      .selectFrom("mensagens")
      .select("id")
      .where("id_externo", "=", `E${seq}`)
      .executeTakeFirstOrThrow();
    return { ...r, mensagemId: m.id };
  };
  const ligarSdr = (extra: Record<string, unknown> = {}) =>
    banco.db
      .insertInto("sdr_config")
      .values({
        workspace_id: ws,
        ligado: true,
        modo: "real",
        modelo: "claude-opus-5-5",
        chave_cifrada: cifrar("chave-falsa-do-provedor"),
        prompt: "Somos uma loja de exemplo.",
        ...extra,
      })
      .execute();
  const ligarFollowUp = (extra: Record<string, unknown> = {}) =>
    banco.db
      .insertInto("follow_up_config")
      .values({
        workspace_id: ws,
        ligado: true,
        modo: "real",
        passos: JSON.stringify([
          { esperaMin: 60, texto: "Oi, {nome}! Viu minha mensagem?" },
          { esperaMin: 24 * 60, texto: "{nome}, sigo à disposição." },
        ]),
        nutricao_ligada: true,
        nutricao: JSON.stringify(["Nutrição A, {nome}", "Nutrição B"]),
        ...extra,
      })
      .execute();
  const estadoFU = () => banco.db.selectFrom("follow_ups").selectAll().executeTakeFirstOrThrow();

  beforeEach(async () => {
    banco = await novoBanco();
    ws = (await criarEspaco(banco.db, "Loja Exemplo")).workspaceId;
    await criarCanal(banco.db, ws);
    wa = whatsappFalso();
    definirWhatsappParaTestes(wa);
    pedidos = [];
    respostas = [];
    definirIAParaTestes(async (p) => {
      pedidos.push(p);
      const proxima = respostas.shift() ?? resposta("Olá! Como posso ajudar?");
      if (proxima instanceof Error) throw proxima;
      return typeof proxima === "function" ? proxima(p) : proxima;
    });
  });
  afterEach(async () => {
    definirIAParaTestes(null);
    definirWhatsappParaTestes(null);
    await banco.fechar();
  });

  it("responde, usa ferramenta no CRM, registra o gasto e envia", async () => {
    await ligarSdr();
    respostas.push(async (p) => {
      const salvar = p.ferramentas.find((f) => f.nome === "salvar_contato");
      expect(await salvar?.executar({ email: "MARIA@EXEMPLO.COM" })).toBe("salvo");
      return resposta("Anotado, Maria! Em que posso ajudar?");
    });
    const m = await receber("Oi! meu email é maria@exemplo.com", br("2026-11-18T10:00:00"));
    expect(await responder(ws, m.mensagemId, () => br("2026-11-18T10:00:10"))).toBe("enviada");
    expect(wa.enviadas.map((e) => e.texto)).toEqual(["Anotado, Maria! Em que posso ajudar?"]);
    expect(pedidos[0]?.sistemaFixo).toContain("Somos uma loja de exemplo.");
    expect(pedidos[0]?.sistemaVariavel).toContain("Nome no CRM: Maria Souza");
    const contato = await banco.db.selectFrom("contatos").selectAll().executeTakeFirstOrThrow();
    expect(contato.email).toBe("maria@exemplo.com");
    const gasto = await banco.db.selectFrom("sdr_gasto").selectAll().executeTakeFirstOrThrow();
    expect([gasto.dia, gasto.tokens_entrada, gasto.tokens_saida, gasto.chamadas]).toEqual(["2026-11-18", 1000, 100, 1]);
    const saida = await banco.db.selectFrom("mensagens").selectAll().where("autor", "=", "sdr").executeTakeFirstOrThrow();
    expect([saida.status, saida.id_externo]).toEqual(["enviada", "SAIDA1"]);
  });

  it("modo teste: só responde aos números de teste", async () => {
    await ligarSdr({ modo: "teste", numeros_teste: ["5511900001111"] });
    const m = await receber("oi", br("2026-11-18T10:00:00"));
    expect(await responder(ws, m.mensagemId)).toBe("fora_do_teste");
    expect(pedidos).toHaveLength(0);
    await banco.db.updateTable("sdr_config").set({ numeros_teste: [TEL] }).execute();
    expect(await responder(ws, m.mensagemId)).toBe("enviada");
  });

  it("conferência: preço fora da base pede uma correção; se insistir, não sai e vai para uma pessoa", async () => {
    await ligarSdr();
    await banco.db.insertInto("sdr_base").values({ workspace_id: ws, tipo: "faq", titulo: "Preço?", conteudo: "R$ 99,90" }).execute();
    respostas.push(resposta("Faço por R$ 49,90!"), resposta("Sai por R$ 99,90."));
    const m1 = await receber("quanto custa?", br("2026-11-18T10:00:00"));
    expect(await responder(ws, m1.mensagemId)).toBe("enviada");
    expect(wa.enviadas.map((e) => e.texto)).toEqual(["Sai por R$ 99,90."]);
    expect(pedidos[1]?.sistemaVariavel).toContain("Correção obrigatória");

    respostas.push(resposta("Promoção: R$ 10!"), resposta("Fica R$ 20 então."));
    const m2 = await receber("e com desconto?", br("2026-11-18T10:05:00"));
    expect(await responder(ws, m2.mensagemId)).toBe("conferencia");
    expect(wa.enviadas).toHaveLength(1);
    const conversa = await banco.db.selectFrom("conversas").selectAll().executeTakeFirstOrThrow();
    expect(conversa.humano_desde).not.toBeNull();
    const tarefa = await banco.db.selectFrom("tarefas").selectAll().executeTakeFirstOrThrow();
    expect(tarefa.descricao).toContain("preço R$ 20,00");
  });

  it("teto diário: passou do teto, o SDR fica quieto sem chamar a IA", async () => {
    await ligarSdr({ teto_tokens_dia: 5000 });
    await banco.db.insertInto("sdr_gasto").values({ workspace_id: ws, dia: "2026-11-18", tokens_entrada: 4900, tokens_saida: 200 }).execute();
    const m = await receber("oi", br("2026-11-18T10:00:00"));
    expect(await responder(ws, m.mensagemId, () => br("2026-11-18T10:00:10"))).toBe("teto");
    expect(pedidos).toHaveLength(0);
    // No dia seguinte o teto zera.
    const m2 = await receber("bom dia", br("2026-11-19T09:00:00"));
    expect(await responder(ws, m2.mensagemId, () => br("2026-11-19T09:00:10"))).toBe("enviada");
  });

  it("três mensagens seguidas recebem uma resposta só, com as três no histórico", async () => {
    await ligarSdr();
    const a = await receber("oi", br("2026-11-18T10:00:00"));
    const b = await receber("tudo bem?", br("2026-11-18T10:00:02"));
    expect(await responder(ws, a.mensagemId)).toBe("nao_e_a_vez");
    expect(await responder(ws, b.mensagemId)).toBe("enviada");
    expect(pedidos[0]?.turnos).toEqual([{ papel: "contato", texto: "oi\ntudo bem?" }]);
    expect(await responder(ws, b.mensagemId)).toBe("nao_e_a_vez"); // repetição da tarefa não responde de novo
    expect(wa.enviadas).toHaveLength(1);
  });

  it("recusa do provedor passa para uma pessoa; erro de limite repete pela fila; chave errada desiste", async () => {
    await ligarSdr();
    respostas.push(resposta(null, { recusou: true }));
    const m = await receber("oi", br("2026-11-18T10:00:00"));
    expect(await responder(ws, m.mensagemId)).toBe("humano");
    expect(wa.enviadas).toHaveLength(0);

    await banco.db.updateTable("conversas").set({ humano_desde: null }).execute();
    respostas.push(new ErroDoProvedor(429, true));
    const m2 = await receber("alô", br("2026-11-18T10:01:00"));
    await expect(responder(ws, m2.mensagemId)).rejects.toBeInstanceOf(ErroDoProvedor);
    respostas.push(new ErroDoProvedor(401, false));
    await expect(responder(ws, m2.mensagemId)).rejects.toBeInstanceOf(ErroDefinitivo);
  });

  it("ponta a ponta pela fila: mensagem recebida → tarefa → SDR responde", async () => {
    await ligarSdr();
    registrarTarefasAgendadas();
    const agora = new Date();
    await receber("oi", agora);
    const rodada = await processarFila(new Date(agora.getTime() + 10_000));
    expect(rodada.feitas).toBe(1);
    expect(wa.enviadas.map((e) => e.texto)).toEqual(["Olá! Como posso ajudar?"]);
  });

  it("follow-up: começa depois da nossa mensagem, envia pronto com {nome}, avança e para quando o lead responde", async () => {
    await ligarSdr();
    await ligarFollowUp();
    const m = await receber("oi", br("2026-11-18T10:00:00"));
    expect(await responder(ws, m.mensagemId, () => br("2026-11-18T10:00:10"))).toBe("enviada");
    let fu = await estadoFU();
    expect([fu.fase, fu.passo, new Date(fu.proximo_em ?? 0)]).toEqual(["cadencia", 0, br("2026-11-18T11:00:10")]);
    const tarefa = await banco.db.selectFrom("fila_tarefas").selectAll().where("tipo", "=", "followup.toque").executeTakeFirstOrThrow();
    const dados = tarefa.dados as { conversaId: string; geracao: number };

    expect(await executarToque(ws, dados, () => br("2026-11-18T11:00:10"))).toBe("enviado");
    expect(wa.enviadas.at(-1)?.texto).toBe("Oi, Maria! Viu minha mensagem?");
    fu = await estadoFU();
    expect([fu.fase, fu.passo, new Date(fu.proximo_em ?? 0)]).toEqual(["cadencia", 1, br("2026-11-19T11:00:10")]);
    const enviada = await banco.db.selectFrom("mensagens").selectAll().where("autor", "=", "follow_up").executeTakeFirstOrThrow();
    expect(enviada.status).toBe("enviada");
    // Repetir a mesma tarefa (queda depois de enviar) não envia de novo.
    expect(await executarToque(ws, dados, () => br("2026-11-18T11:00:20"))).toBe("velho");

    await receber("oi, vi sim", br("2026-11-18T15:00:00"));
    fu = await estadoFU();
    expect([fu.fase, fu.motivo_parada]).toEqual(["parado", "respondeu"]);
    const total = wa.enviadas.length;
    expect(await executarToque(ws, dados, () => br("2026-11-19T11:00:10"))).toBe("velho");
    expect(wa.enviadas).toHaveLength(total);
  });

  it("follow-up nunca sai fora da janela: sábado depois das 12h vai para segunda 08h, domingo reagenda", async () => {
    await ligarSdr();
    await ligarFollowUp();
    const m = await receber("oi", br("2026-11-21T11:30:00")); // sábado
    expect(await responder(ws, m.mensagemId, () => br("2026-11-21T11:30:10"))).toBe("enviada");
    let fu = await estadoFU();
    expect(new Date(fu.proximo_em ?? 0)).toEqual(br("2026-11-23T08:00:00"));
    // Relógio atrasado: a tarefa roda no domingo. Não envia; espera a segunda.
    await banco.db.updateTable("follow_ups").set({ proximo_em: br("2026-11-21T11:59:00") }).execute();
    const enviadasAntes = wa.enviadas.length;
    expect(await executarToque(ws, { conversaId: fu.conversa_id, geracao: fu.geracao }, () => br("2026-11-22T10:00:00"))).toBe(
      "reagendado",
    );
    expect(wa.enviadas).toHaveLength(enviadasAntes);
    fu = await estadoFU();
    expect(new Date(fu.proximo_em ?? 0)).toEqual(br("2026-11-23T08:00:00"));
  });

  it("depois do último passo vem a nutrição semanal, sem fim; negócio fechado para tudo", async () => {
    await ligarSdr();
    await ligarFollowUp();
    const m = await receber("oi", br("2026-11-18T10:00:00"));
    await responder(ws, m.mensagemId, () => br("2026-11-18T10:00:10"));
    let fu = await estadoFU();
    const toque = (quando: string) =>
      executarToque(ws, { conversaId: fu.conversa_id, geracao: fu.geracao }, () => br(quando));
    expect(await toque("2026-11-18T11:00:10")).toBe("enviado");
    expect(await toque("2026-11-19T11:00:10")).toBe("enviado");
    fu = await estadoFU();
    expect([fu.fase, new Date(fu.proximo_em ?? 0)]).toEqual(["nutricao", br("2026-11-26T11:00:10")]);
    expect(await toque("2026-11-26T11:00:10")).toBe("enviado");
    expect(await toque("2026-12-03T11:00:10")).toBe("enviado");
    expect(await toque("2026-12-10T11:00:10")).toBe("enviado");
    expect(wa.enviadas.slice(-3).map((e) => e.texto)).toEqual(["Nutrição A, Maria", "Nutrição B", "Nutrição A, Maria"]);

    const contato = await banco.db.selectFrom("contatos").select("id").executeTakeFirstOrThrow();
    const funil = await banco.db.insertInto("funis").values({ workspace_id: ws, nome: "Vendas" }).returning("id").executeTakeFirstOrThrow();
    const etapa = await banco.db
      .insertInto("etapas")
      .values({ workspace_id: ws, funil_id: funil.id, nome: "Novo" })
      .returning("id")
      .executeTakeFirstOrThrow();
    await banco.db
      .insertInto("negocios")
      .values({ workspace_id: ws, titulo: "Venda", funil_id: funil.id, etapa_id: etapa.id, contato_id: contato.id, status: "ganho", fechado_em: br("2026-12-15T10:00:00"), campos: "{}" })
      .execute();
    expect(await toque("2026-12-17T11:00:10")).toBe("parado");
    fu = await estadoFU();
    expect([fu.fase, fu.motivo_parada]).toEqual(["parado", "negocio_fechado"]);
  });

  it("follow-up em modo teste só corre para o número de teste; atendimento humano para tudo", async () => {
    await ligarSdr();
    await ligarFollowUp({ modo: "teste", numero_teste: "5511900001111" });
    const m = await receber("oi", br("2026-11-18T10:00:00"));
    await responder(ws, m.mensagemId, () => br("2026-11-18T10:00:10"));
    expect(await banco.db.selectFrom("follow_ups").selectAll().execute()).toHaveLength(0);

    await banco.db.updateTable("follow_up_config").set({ numero_teste: TEL }).execute();
    const m2 = await receber("e aí?", br("2026-11-18T10:10:00"));
    await responder(ws, m2.mensagemId, () => br("2026-11-18T10:10:10"));
    let fu = await estadoFU();
    expect(fu.fase).toBe("cadencia");
    await banco.db.updateTable("conversas").set({ humano_desde: br("2026-11-18T10:20:00") }).execute();
    expect(await executarToque(ws, { conversaId: fu.conversa_id, geracao: fu.geracao }, () => br("2026-11-18T11:10:10"))).toBe("parado");
    fu = await estadoFU();
    expect(fu.motivo_parada).toBe("humano");
  });
});
