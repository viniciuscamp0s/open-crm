import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RESERVA_SEM_DADO } from "@/lib/sdr/perguntas";
import { PERGUNTA_DO_PRAZO } from "@/lib/sdr/prazo";
import { cifrar } from "@/server/cifra";
import { definirIAParaTestes, type RespostaIA } from "@/server/sdr/ia";
import { responder } from "@/server/sdr/motor";
import { executarSilencioDoPrazo } from "@/server/sdr/prazo";
import { registrarMensagem } from "@/server/whatsapp/entrada";
import { definirWhatsappParaTestes } from "@/server/whatsapp/evolution";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";
import { criarEspaco } from "../apoio/dados";
import { criarCanal, whatsappFalso } from "../apoio/whatsapp";

process.env.OPEN_CRM_CHAVE_CIFRA ??= "chave-de-cifra-dos-testes-com-32-caracteres-ou-mais";

const br = (iso: string) => new Date(`${iso}-03:00`);
const TEL = "5511988887777";
const resposta = (texto: string | null): RespostaIA => ({ texto, tokensEntrada: 1, tokensSaida: 1, chamadas: 1, recusou: false });

describe("SDR: a última pergunta antes de encaminhar", () => {
  let banco: BancoDeTeste;
  let ws: string;
  let wa: ReturnType<typeof whatsappFalso>;
  let ferramenta: Record<string, unknown> | null;
  let seq = 0;

  const receber = async (texto: string, quando: Date) => {
    await registrarMensagem(
      ws,
      { idExterno: `P${++seq}`, deMim: false, jid: `${TEL}@s.whatsapp.net`, telefone: TEL, nome: "Maria", tipo: "texto", texto },
      quando,
    );
    const m = await banco.db.selectFrom("mensagens").select("id").where("id_externo", "=", `P${seq}`).executeTakeFirstOrThrow();
    return m.id;
  };
  /** Uma rodada: o contato escreve e a IA (falsa) chama a ferramenta pedida, se houver. */
  const rodada = async (texto: string, hora: string, argumentos: Record<string, unknown> | null) => {
    ferramenta = argumentos;
    const id = await receber(texto, br(hora));
    return responder(ws, id, () => new Date(br(hora).getTime() + 10_000));
  };
  const conversa = () => banco.db.selectFrom("conversas").selectAll().executeTakeFirstOrThrow();
  const tarefasDoPrazo = () => banco.db.selectFrom("fila_tarefas").selectAll().where("tipo", "=", "sdr.prazo").execute();
  const enviadas = () => wa.enviadas.map((e) => e.texto);
  /** Faz a pergunta do prazo às `hora` e devolve os dados da tarefa de silêncio. */
  const perguntar = async (hora: string) => {
    await rodada("quero fechar", hora, { motivo: "quer fechar", qualificado: true });
    const [t] = await tarefasDoPrazo();
    if (!t) throw new Error("sem tarefa do prazo");
    return t.dados as Record<string, unknown>;
  };
  const silencio = (dados: Record<string, unknown>, hora: string) => executarSilencioDoPrazo(ws, dados, () => br(hora));

  beforeEach(async () => {
    banco = await novoBanco();
    ws = (await criarEspaco(banco.db, "Loja Exemplo")).workspaceId;
    await criarCanal(banco.db, ws);
    wa = whatsappFalso();
    definirWhatsappParaTestes(wa);
    definirIAParaTestes(async (p) => {
      if (ferramenta) await p.ferramentas.find((f) => f.nome === "passar_para_humano")?.executar(ferramenta);
      return resposta("Certo, a equipe continua com você.");
    });
    await banco.db
      .insertInto("sdr_config")
      .values({ workspace_id: ws, ligado: true, modo: "real", modelo: "claude-opus-5-5", chave_cifrada: cifrar("chave-falsa"), prompt: "" })
      .execute();
  });
  afterEach(async () => {
    definirIAParaTestes(null);
    definirWhatsappParaTestes(null);
    await banco.fechar();
  });

  it("qualificado sem prazo não passa: sai a pergunta exata e o silêncio fica agendado para 2 h depois", async () => {
    await perguntar("2026-11-18T10:00:00");
    expect(enviadas()).toEqual([PERGUNTA_DO_PRAZO]);
    expect((await conversa()).humano_desde).toBeNull();
    const [t] = await tarefasDoPrazo();
    expect(new Date(t?.executar_em ?? 0)).toEqual(br("2026-11-18T12:00:10"));
  });

  it("pedido de pessoa nunca espera a pergunta", async () => {
    expect(await rodada("quero falar com alguém", "2026-11-18T10:00:00", { motivo: "pediu pessoa", qualificado: false })).toBe("humano");
    expect((await conversa()).humano_desde).not.toBeNull();
    expect(await tarefasDoPrazo()).toHaveLength(0);
  });

  it("prazo já dito não se pergunta e vai escrito na tarefa", async () => {
    await rodada("quero começar mês que vem", "2026-11-18T10:00:00", { motivo: "pronto.", qualificado: true, prazo: "mês que vem" });
    expect((await conversa()).humano_desde).not.toBeNull();
    expect(enviadas()).not.toContain(PERGUNTA_DO_PRAZO);
    const t = await banco.db.selectFrom("tarefas").select("descricao").executeTakeFirstOrThrow();
    expect(t.descricao).toBe("pronto. Prazo: mês que vem");
  });

  it("qualquer resposta à pergunta encaminha, mesmo que a IA esqueça a ferramenta", async () => {
    const dados = await perguntar("2026-11-18T10:00:00");
    expect(await rodada("ainda não sei", "2026-11-18T10:05:00", null)).toBe("humano");
    expect((await conversa()).humano_desde).not.toBeNull();
    expect(enviadas()).toEqual([PERGUNTA_DO_PRAZO, "Certo, a equipe continua com você."]);
    expect(await silencio(dados, "2026-11-18T12:00:10")).toBe("velho");
  });

  it("2 h de silêncio encaminha sem mandar nada ao contato, uma vez só", async () => {
    const dados = await perguntar("2026-11-18T10:00:00");
    expect(await silencio(dados, "2026-11-18T12:00:10")).toBe("encaminhado");
    expect((await conversa()).humano_desde).not.toBeNull();
    expect(enviadas()).toEqual([PERGUNTA_DO_PRAZO]);
    expect(await silencio(dados, "2026-11-18T12:05:00")).toBe("velho");
  });

  it("contato respondeu (ainda sem o SDR processar): o silêncio não encaminha", async () => {
    const dados = await perguntar("2026-11-18T10:00:00");
    await receber("semana que vem", br("2026-11-18T11:00:00"));
    expect(await silencio(dados, "2026-11-18T12:00:10")).toBe("velho");
    expect((await conversa()).humano_desde).toBeNull();
  });

  it("silêncio não encaminha com SDR desligado, saída pedida, SDR pausado, envio falho ou resposta da equipe", async () => {
    const dados = await perguntar("2026-11-18T10:00:00");
    const naoEncaminha = async () => {
      expect(await silencio(dados, "2026-11-18T12:00:10")).toBe("velho");
      expect((await conversa()).humano_desde).toBeNull();
    };
    await banco.db.updateTable("sdr_config").set({ ligado: false }).execute();
    await naoEncaminha();
    await banco.db.updateTable("sdr_config").set({ ligado: true }).execute();
    await banco.db.updateTable("conversas").set({ saiu_em: new Date() }).execute();
    await naoEncaminha();
    await banco.db.updateTable("conversas").set({ saiu_em: null, sdr_pausado: true }).execute();
    await naoEncaminha();
    await banco.db.updateTable("conversas").set({ sdr_pausado: false }).execute();
    const saida = () => banco.db.updateTable("mensagens").where("autor", "=", "sdr");
    await saida().set({ status: "falhou" }).execute();
    await naoEncaminha();
    await saida().set({ status: "enviada" }).execute();
    await sql`update mensagens set autor = 'humano', direcao = 'saida', criado_em = now() + interval '1 minute' where autor = 'contato'`.execute(banco.db);
    await naoEncaminha();
  });

  const P1 = "É para você ou para a empresa?";
  const P2 = "Como prefere pagar?";
  const comPerguntas = () => banco.db.updateTable("sdr_config").set({ perguntas: [P1, P2] }).execute();
  const fechar = { motivo: "quer fechar", qualificado: true };

  it("perguntas da empresa saem uma por mensagem, antes do prazo, e só então encaminha", async () => {
    await comPerguntas();
    await rodada("quero fechar", "2026-11-18T10:00:00", fechar);
    await rodada("pra mim", "2026-11-18T10:01:00", { ...fechar, respondidas: [1] });
    await rodada("no cartão", "2026-11-18T10:02:00", { ...fechar, respondidas: [1, 2] });
    expect(enviadas()).toEqual([P1, P2, PERGUNTA_DO_PRAZO]);
    expect((await conversa()).humano_desde).toBeNull();
    expect(await rodada("mês que vem", "2026-11-18T10:03:00", null)).toBe("humano");
  });

  it("quem só diz 'não sei' recebe a reserva e não vai à equipe pelo prazo nem pelo silêncio", async () => {
    await comPerguntas();
    await rodada("quero fechar", "2026-11-18T10:00:00", fechar);
    await rodada("não sei", "2026-11-18T10:01:00", fechar);
    await rodada("não sei", "2026-11-18T10:02:00", fechar);
    const [t] = (await tarefasDoPrazo()).slice(-1);
    expect(await silencio(t?.dados as Record<string, unknown>, "2026-11-18T12:30:00")).toBe("velho");
    await rodada("ainda não sei", "2026-11-18T10:03:00", null);
    expect(enviadas()).toEqual([P1, P2, PERGUNTA_DO_PRAZO, RESERVA_SEM_DADO]);
    expect((await conversa()).humano_desde).toBeNull();
    await rodada("não sei mesmo", "2026-11-18T10:04:00", fechar);
    const tarefa = await banco.db.selectFrom("tarefas").select("descricao").executeTakeFirstOrThrow();
    expect(tarefa.descricao).toContain("não está qualificado");
    expect(enviadas().filter((e) => e === RESERVA_SEM_DADO)).toHaveLength(1);
  });

  it("silêncio numa pergunta da empresa encaminha quem já disse um dado", async () => {
    await comPerguntas();
    await rodada("quero fechar", "2026-11-18T10:00:00", fechar);
    await rodada("pra minha empresa", "2026-11-18T10:01:00", { ...fechar, respondidas: [1] });
    const [t] = (await tarefasDoPrazo()).slice(-1);
    expect(await silencio(t?.dados as Record<string, unknown>, "2026-11-18T12:30:00")).toBe("encaminhado");
    expect(enviadas()).toEqual([P1, P2]);
  });

  it("fora do horário espera a próxima janela; depois de 48 h não faz nada", async () => {
    const dados = await perguntar("2026-11-21T19:00:00"); // sábado
    expect(await silencio(dados, "2026-11-22T10:00:00")).toBe("reagendado"); // domingo
    expect((await conversa()).humano_desde).toBeNull();
    const horarios = (await tarefasDoPrazo()).map((t) => new Date(t.executar_em).toISOString());
    expect(horarios).toContain(br("2026-11-23T08:00:00").toISOString());
    expect(await silencio(dados, "2026-11-23T19:30:00")).toBe("velho");
    expect((await conversa()).humano_desde).toBeNull();
  });
});
