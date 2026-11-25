import { describe, expect, it } from "vitest";
import { conferirEstilo, limparPontuacao, respondeANossaPergunta, ultimaPerguntaNossa } from "@/lib/sdr/estilo";
import { montarSistema } from "@/lib/sdr/prompt";
import { recusaExplicita } from "@/lib/sdr/recusa";

// Cada caso é um erro real que um agente SDR em produção cometeu (inteligencia-sdr, docs/05).

describe("inteligência de vendas do SDR", () => {
  it("as regras fixas do método vão no começo do sistema", () => {
    const s = montarSistema({ nomeAtendente: null, nomeEmpresa: "X", promptEmpresa: "", base: [] });
    expect(s.texto.startsWith("# REGRAS DO SISTEMA")).toBe(true);
    expect(s.texto).toContain("Nunca peça desculpa");
    expect(s.texto).toContain("passar_para_humano");
  });

  it("pontuação de robô se limpa sem gastar outra chamada", () => {
    expect(limparPontuacao("Claro — vamos lá")).toBe("Claro, vamos lá");
    expect(limparPontuacao("Entendi... então me conta")).toBe("Entendi, então me conta");
    expect(limparPontuacao("Tem dois planos; o básico e o completo")).toBe("Tem dois planos, o básico e o completo");
    expect(limparPontuacao("Vamos lá…")).toBe("Vamos lá.");
    expect(limparPontuacao("Oi!\n\nTudo certo…\nE aí?")).toBe("Oi!\n\nTudo certo.\nE aí?");
  });

  it("desculpa, bordão de disponibilidade e tamanho voltam como correção", () => {
    expect(conferirEstilo("Desculpa a demora!", null)).toContain("a resposta pede desculpa");
    expect(conferirEstilo("Fico à disposição", null).join()).toContain("fico a disposicao");
    expect(conferirEstilo("a\n\nb\n\nc\n\nd\n\ne", null).join()).toContain("5 parágrafos");
    expect(conferirEstilo("x".repeat(301), null).join()).toContain("300 caracteres");
    expect(conferirEstilo("Oi! Me conta o que você procura?", null)).toEqual([]);
  });

  it("nunca responde à pergunta do nosso lado como se fosse o contato", () => {
    const pergunta = "Isso já ajuda a entender melhor?";
    expect(respondeANossaPergunta("Ajuda sim.", pergunta)).toBe(true);
    expect(respondeANossaPergunta("Sim", pergunta)).toBe(false);
    expect(conferirEstilo("Ajuda sim. Qual é o seu nome?", pergunta).join()).toContain("pergunta do nosso lado");
    expect(
      ultimaPerguntaNossa([
        { papel: "contato", texto: "oi" },
        { papel: "atendente", texto: "Olá! Isso já ajuda a entender melhor?" },
        { papel: "contato", texto: "ok" },
      ]),
    ).toBe("Isso já ajuda a entender melhor?");
  });

  it("recusa explícita para sem IA; preço, dúvida e 'não' de resposta nunca são recusa", () => {
    expect(recusaExplicita("Não tenho interesse")).toBe("sem_interesse");
    expect(recusaExplicita("quem te passou meu número?")).toBe("nao_reconhece_o_contato");
    expect(recusaExplicita("De onde tirou meu número? Quanto custa?")).toBeNull();
    expect(recusaExplicita("Não, é a primeira vez")).toBeNull();
    expect(recusaExplicita("Tenho interesse sim, como funciona?")).toBeNull();
    expect(recusaExplicita("")).toBeNull();
  });
});
