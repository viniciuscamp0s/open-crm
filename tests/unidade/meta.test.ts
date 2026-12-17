import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { ABERTURA_PADRAO, decidirAbertura, montarAbertura, proximaVaga, validarFrases } from "@/lib/meta/abertura";
import { assinaturaValida } from "@/lib/meta/assinatura";
import { lerCadastroMeta } from "@/lib/meta/cadastro";
import { lerNotificacao } from "@/lib/meta/webhook";
import { conversarGroq } from "@/server/sdr/openai";

describe("cadastro da Meta", () => {
  it("confere HMAC-SHA256 do corpo exato", () => {
    const segredo = "segredo";
    const corpo = '{"object":"page"}';
    const assinatura = `sha256=${createHmac("sha256", segredo).update(corpo).digest("hex")}`;
    expect(assinaturaValida(corpo, assinatura, segredo)).toBe(true);
    expect(assinaturaValida(`${corpo} `, assinatura, segredo)).toBe(false);
    expect(assinaturaValida(corpo, null, segredo)).toBe(false);
    expect(assinaturaValida(corpo, assinatura.replace("sha256=", "sha1="), segredo)).toBe(false);
  });

  it("lê só notificações leadgen válidas e limita a 100", () => {
    const mudanca = {
      field: "leadgen",
      value: { page_id: "12345", leadgen_id: "67890", form_id: "11111", created_time: 1_800_000_000 },
    };
    const lidas = lerNotificacao({ object: "page", entry: [{ changes: [mudanca, { field: "feed", value: {} }] }] });
    expect(lidas).toEqual([
      { pageId: "12345", leadgenId: "67890", formId: "11111", criadoEm: new Date(1_800_000_000_000) },
    ]);
    expect(lerNotificacao({ object: "user", entry: [{ changes: [mudanca] }] })).toEqual([]);
    expect(lerNotificacao({ object: "page", entry: [{ changes: Array.from({ length: 101 }, () => mudanca) }] })).toHaveLength(100);
  });

  it("transforma os campos da Graph em lead e pares legíveis", () => {
    const r = lerCadastroMeta(
      [
        { name: "full_name", values: ["Maria Silva"] },
        { name: "phone_number", values: ["+55 11 99999-0000"] },
        { name: "city", values: ["São Paulo"] },
        { name: "qual_seu_orcamento?", values: ["entre_300_e_500"] },
      ],
      { city: "Cidade", "qual_seu_orcamento?": "Qual seu orçamento?" },
    );
    expect(r.corpo).toMatchObject({ full_name: "Maria Silva", phone_number: "+55 11 99999-0000", city: "São Paulo" });
    expect(r.pares).toEqual([
      { pergunta: "Cidade", resposta: "São Paulo" },
      { pergunta: "Qual seu orçamento?", resposta: "entre 300 e 500" },
    ]);
  });

  it("monta as mensagens sem interpretar $& e valida os marcadores", () => {
    expect(montarAbertura(["Oi {primeiro_nome}, tudo bem?"], { primeiroNome: "$&", atendente: "Ana", empresa: "X" }))
      .toEqual(["Oi $&, tudo bem?"]);
    expect(montarAbertura([ABERTURA_PADRAO[0] ?? ""], { primeiroNome: "", atendente: "", empresa: "Loja" }))
      .toEqual(["Oi, tudo bem? Aqui é da Loja."]);
    expect(validarFrases(ABERTURA_PADRAO)).toBe(true);
    expect(validarFrases(["Oi {empresa} {empresa}"])).toBe(false);
    expect(validarFrases(["Oi {nome}"])).toBe(false);
  });

  const base = {
    paginaLigada: true,
    abrir: true,
    freioEm: null,
    ligadoDesde: new Date("2026-12-17T09:00:00Z"),
    criadoEm: new Date("2026-12-17T10:00:00Z"),
    agora: new Date("2026-12-17T11:00:00Z"),
    whatsappConectado: true,
    saiu: false,
    humano: false,
    temMensagem: false,
    modoSdr: "real" as const,
    numerosTeste: [],
    telefone: "5511999990000",
  };

  it("barra cadastro velho, anterior à ligação, freio e número fora do teste", () => {
    expect(decidirAbertura({ ...base, criadoEm: new Date("2026-12-17T03:59:59Z") })).toMatchObject({ abrir: false, estado: "atrasado" });
    expect(decidirAbertura({ ...base, criadoEm: new Date("2026-12-17T08:59:59Z") })).toMatchObject({ abrir: false, estado: "atrasado" });
    expect(decidirAbertura({ ...base, freioEm: base.agora })).toMatchObject({ abrir: false, estado: "freio" });
    expect(decidirAbertura({ ...base, modoSdr: "teste", numerosTeste: [] })).toMatchObject({ abrir: false, estado: "fora_do_teste" });
    expect(decidirAbertura(base)).toEqual({ abrir: true });
  });

  it("respeita 10 por hora, 60 por dia e o intervalo", () => {
    const agora = new Date("2026-12-17T12:00:00Z");
    const dez = Array.from({ length: 10 }, (_, i) => new Date(agora.getTime() - (10 - i) * 60_000));
    expect(proximaVaga({ tentativas: dez, naoAntesDe: agora, agora, intervaloMs: () => 20_000 }))
      .toEqual(new Date("2026-12-17T12:50:00Z"));
    const sessenta = Array.from({ length: 60 }, (_, i) => new Date(agora.getTime() - (60 - i) * 10 * 60_000));
    expect(proximaVaga({ tentativas: sessenta, naoAntesDe: agora, agora, intervaloMs: () => 20_000 }))
      .toEqual(new Date("2026-12-18T02:00:00Z"));
    expect(proximaVaga({ tentativas: [], naoAntesDe: agora, agora, intervaloMs: () => 60_000 })).toBeNull();
  });
});

describe("Groq", () => {
  it("usa a URL da Groq e envia somente os parâmetros aceitos", async () => {
    const falso = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: "Oi" } }], usage: {} }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    await conversarGroq({
      modelo: "llama-3.3-70b-versatile",
      chave: "teste",
      sistemaFixo: "fixo",
      sistemaVariavel: "variável",
      turnos: [{ papel: "contato", texto: "oi" }],
      ferramentas: [{ nome: "salvar", descricao: "salva", parametros: { type: "object" }, executar: async () => "ok" }],
    });
    expect(String(falso.mock.calls[0]?.[0])).toBe("https://api.groq.com/openai/v1/chat/completions");
    const corpo = JSON.parse(String((falso.mock.calls[0]?.[1] as RequestInit | undefined)?.body));
    expect(Object.keys(corpo).sort()).toEqual(["max_completion_tokens", "messages", "model", "tool_choice", "tools"]);
    expect(corpo).not.toHaveProperty("reasoning_effort");
    falso.mockRestore();
  });
});
