import { describe, expect, it } from "vitest";
import { chaveDoPedido, lerChave, montarChave } from "@/lib/api/chave";
import { etiquetasNovas, lerEtiquetas, normalizarEtiqueta } from "@/lib/automacoes/etiquetas";
import { EVENTO_DA_LINHA_DO_TEMPO, EVENTOS, GATILHOS } from "@/lib/automacoes/eventos";
import {
  condicaoPassa,
  condicoesPassam,
  decidirTrava,
  EXECUCOES_POR_HORA,
  esquemaAutomacao,
  PROFUNDIDADE_MAXIMA,
} from "@/lib/automacoes/regras";
import { lerLead } from "@/lib/entrada";
import { conferirUrlDeWebhook, ipProibido } from "@/lib/webhooks/rede";
import { assinar, conferirAssinatura } from "@/server/webhooks/assinatura";

const U = "11111111-1111-4111-8111-111111111111";

describe("eventos", () => {
  it("todo evento da linha do tempo é um evento público, e tarefa criada não é gatilho", () => {
    for (const e of Object.values(EVENTO_DA_LINHA_DO_TEMPO)) expect(EVENTOS).toContain(e);
    expect(GATILHOS).not.toContain("tarefa.criada");
  });
});

describe("condições", () => {
  const f = { funilId: U, etapaId: U, origem: "Instagram", etiquetas: ["vip"], valorCentavos: 150_000, texto: "Quero orçamento" };
  it("compara texto sem acento e sem caixa", () => {
    expect(condicaoPassa({ campo: "origem", operador: "igual", valor: "instagram" }, f)).toBe(true);
    expect(condicaoPassa({ campo: "texto", operador: "contem", valor: "ORÇAMENTO" }, f)).toBe(true);
    expect(condicaoPassa({ campo: "texto", operador: "nao_contem", valor: "preço" }, f)).toBe(true);
  });
  it("valor em reais, com vírgula ou ponto", () => {
    expect(condicaoPassa({ campo: "valor", operador: "maior_que", valor: "1.000,00" }, f)).toBe(true);
    expect(condicaoPassa({ campo: "valor", operador: "menor_que", valor: "1500" }, f)).toBe(false);
    expect(condicaoPassa({ campo: "valor", operador: "igual", valor: "1500,00" }, f)).toBe(true);
  });
  it("etiqueta: tem e não tem", () => {
    expect(condicaoPassa({ campo: "etiqueta", operador: "igual", valor: "VIP" }, f)).toBe(true);
    expect(condicaoPassa({ campo: "etiqueta", operador: "diferente", valor: "vip" }, f)).toBe(false);
  });
  it("dado que o evento não tem nunca passa", () => {
    expect(condicaoPassa({ campo: "etapa", operador: "diferente", valor: U }, { origem: "x" })).toBe(false);
    expect(condicoesPassam([], {})).toBe(true);
  });
});

describe("trava contra laço", () => {
  it("barra a automação que já está na cadeia", () => {
    expect(decidirTrava({ automacaoId: "a", cadeia: ["b", "a"], execucoesNaUltimaHora: 0 }).pode).toBe(false);
  });
  it("barra cadeia longa", () => {
    const cadeia = Array.from({ length: PROFUNDIDADE_MAXIMA }, (_, i) => `x${i}`);
    expect(decidirTrava({ automacaoId: "a", cadeia, execucoesNaUltimaHora: 0 }).pode).toBe(false);
    expect(decidirTrava({ automacaoId: "a", cadeia: cadeia.slice(1), execucoesNaUltimaHora: 0 }).pode).toBe(true);
  });
  it("barra o laço lento (muitas execuções no mesmo alvo)", () => {
    expect(decidirTrava({ automacaoId: "a", cadeia: [], execucoesNaUltimaHora: EXECUCOES_POR_HORA }).pode).toBe(false);
  });
});

describe("formato da automação", () => {
  it("parado exige dias; outros gatilhos descartam dias", () => {
    const acoes = [{ tipo: "etiquetar", etiqueta: "Quente" }];
    expect(esquemaAutomacao.safeParse({ nome: "x", gatilho: "negocio.parado", acoes }).success).toBe(false);
    const r = esquemaAutomacao.parse({ nome: "x", gatilho: "contato.criado", diasParado: 5, acoes });
    expect(r.diasParado).toBeNull();
    expect(r.acoes[0]).toEqual({ tipo: "etiquetar", etiqueta: "quente" });
  });
  it("recusa ação desconhecida e automação sem ação", () => {
    expect(esquemaAutomacao.safeParse({ nome: "x", gatilho: "contato.criado", acoes: [] }).success).toBe(false);
    expect(esquemaAutomacao.safeParse({ nome: "x", gatilho: "contato.criado", acoes: [{ tipo: "apagar_tudo" }] }).success).toBe(false);
  });
});

describe("etiquetas", () => {
  it("normaliza, separa e não repete", () => {
    expect(normalizarEtiqueta("  Cliente   VIP ")).toBe("cliente vip");
    expect(normalizarEtiqueta("a,b")).toBeNull();
    expect(lerEtiquetas("vip, Quente; vip\nnovo")).toEqual(["vip", "quente", "novo"]);
    expect(etiquetasNovas(["vip"], ["vip", "quente"])).toEqual(["quente"]);
  });
});

describe("anti-SSRF", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.10", "169.254.169.254", "100.64.0.1", "0.0.0.0",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::a00:1", "lixo",
  ])("%s é proibido", (ip) => expect(ipProibido(ip)).toBe(true));
  it.each(["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])("%s é permitido", (ip) =>
    expect(ipProibido(ip)).toBe(false),
  );
  it("confere a URL", () => {
    expect(conferirUrlDeWebhook("https://hooks.exemplo.com/x", false).ok).toBe(true);
    expect(conferirUrlDeWebhook("http://hooks.exemplo.com/x", false).ok).toBe(false);
    expect(conferirUrlDeWebhook("https://localhost/x", false).ok).toBe(false);
    expect(conferirUrlDeWebhook("https://n8n.local/x", false).ok).toBe(false);
    expect(conferirUrlDeWebhook("https://169.254.169.254/x", false).ok).toBe(false);
    expect(conferirUrlDeWebhook("https://[::1]/x", false).ok).toBe(false);
    expect(conferirUrlDeWebhook("https://user:senha@exemplo.com/x", false).ok).toBe(false);
    expect(conferirUrlDeWebhook("http://n8n:5678/webhook/x", true).ok).toBe(true);
  });
});

describe("assinatura do webhook", () => {
  it("confere a própria assinatura e recusa corpo mudado ou pedido velho", () => {
    const cab = assinar("whsec_teste", '{"a":1}', 1_800_000_000);
    expect(conferirAssinatura("whsec_teste", '{"a":1}', cab, 1_800_000_010)).toBe(true);
    expect(conferirAssinatura("whsec_teste", '{"a":2}', cab, 1_800_000_010)).toBe(false);
    expect(conferirAssinatura("whsec_outro", '{"a":1}', cab, 1_800_000_010)).toBe(false);
    expect(conferirAssinatura("whsec_teste", '{"a":1}', cab, 1_800_001_000)).toBe(false);
  });
});

describe("chave da API", () => {
  it("lê o formato e o cabeçalho", () => {
    const segredo = "A".repeat(43);
    const chave = montarChave("0123456789ab", segredo);
    expect(lerChave(chave)).toEqual({ prefixo: "0123456789ab", segredo });
    expect(lerChave("ocrm_xyz_abc")).toBeNull();
    expect(chaveDoPedido(`Bearer ${chave}`, null)).toBe(chave);
    expect(chaveDoPedido(null, chave)).toBe(chave);
  });
});

describe("lead do link de entrada", () => {
  it("aceita nomes de campo variados e normaliza telefone e e-mail", () => {
    const r = lerLead({ Name: "Ana", last_name: "Lima", Phone: "(11) 98888-7777", EMAIL: "ANA@X.COM", utm_source: "google" });
    expect(r).toEqual({
      ok: true,
      lead: expect.objectContaining({ nome: "Ana Lima", telefone: "5511988887777", email: "ana@x.com", utm: { utm_source: "google" } }),
    });
  });
  it("exige telefone ou e-mail, recusa telefone ruim e pega robô", () => {
    expect(lerLead({ nome: "Ana" })).toEqual({ ok: false, motivo: "sem_contato" });
    expect(lerLead({ telefone: "12" })).toEqual({ ok: false, motivo: "telefone_invalido" });
    expect(lerLead({ email: "a@b.com", _site: "spam" })).toEqual({ ok: false, motivo: "armadilha" });
  });
});

describe("IP do visitante", () => {
  it("lê da direita, pula proxy confiável e ignora o que o visitante inventa no começo", async () => {
    const { ipDoVisitante } = await import("@/lib/ip");
    const confiaveis = ["127.0.0.1/32", "10.0.0.0/8"];
    expect(ipDoVisitante("1.2.3.4, 203.0.113.9, 10.0.0.2", confiaveis)).toBe("203.0.113.9");
    expect(ipDoVisitante("203.0.113.9", confiaveis)).toBe("203.0.113.9");
    expect(ipDoVisitante("127.0.0.1", confiaveis)).toBeNull();
    expect(ipDoVisitante(null, confiaveis)).toBeNull();
  });
});
