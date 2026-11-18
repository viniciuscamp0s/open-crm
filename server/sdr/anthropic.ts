import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { Ferramenta, PedidoIA, RespostaIA } from "./ia";
import { ErroDoProvedor, MAX_RODADAS, MAX_TOKENS_RESPOSTA, TEMPO_LIMITE_MS } from "./ia";

// Provedor Anthropic (Claude), pelo SDK oficial. Escolhas (docs/sdr.md):
// - modelo padrão claude-opus-5-5, com esforço "low": conversa curta de WhatsApp não precisa de raciocínio
//   longo, e o esforço baixo corta tokens e espera;
// - a parte fixa do sistema vai com cache_control (o prefixo se repete em toda resposta do espaço);
// - nos modelos que aceitam, recusa de segurança cai para outro modelo do próprio provedor
//   (fallbacks "default"); se mesmo assim recusar, a conversa passa para uma pessoa.

const COM_FALLBACK = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);
const COM_ESFORCO = /^claude-(opus-5|sonnet-5|fable-5|mythos-5|haiku-5|opus-4-[5-8])/;

function paraFerramenta(f: Ferramenta): Anthropic.Beta.BetaTool {
  return {
    name: f.nome,
    description: f.descricao,
    input_schema: f.parametros as Anthropic.Beta.BetaTool.InputSchema,
  };
}

function erroDoProvedor(erro: unknown): ErroDoProvedor {
  if (erro instanceof Anthropic.APIConnectionError) return new ErroDoProvedor(null, true);
  if (erro instanceof Anthropic.APIError) {
    const status = erro.status ?? null;
    return new ErroDoProvedor(status, status === 429 || status === 529 || (status ?? 0) >= 500);
  }
  return new ErroDoProvedor(null, false);
}

export async function conversarAnthropic(p: PedidoIA): Promise<RespostaIA> {
  const cliente = new Anthropic({ apiKey: p.chave, timeout: TEMPO_LIMITE_MS, maxRetries: 1 });
  const sistema: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: "text", text: p.sistemaFixo, cache_control: { type: "ephemeral" } },
  ];
  if (p.sistemaVariavel.trim()) sistema.push({ type: "text", text: p.sistemaVariavel });
  const mensagens: Anthropic.Beta.BetaMessageParam[] = p.turnos.map((t) => ({
    role: t.papel === "contato" ? "user" : "assistant",
    content: t.texto,
  }));
  const ferramentas = p.ferramentas.map(paraFerramenta);
  const porNome = new Map(p.ferramentas.map((f) => [f.nome, f]));
  const fallback = COM_FALLBACK.has(p.modelo);
  const r: RespostaIA = { texto: null, tokensEntrada: 0, tokensSaida: 0, chamadas: 0, recusou: false };

  for (let rodada = 0; rodada < MAX_RODADAS; rodada++) {
    let resposta: Anthropic.Beta.BetaMessage;
    try {
      resposta = await cliente.beta.messages.create({
        model: p.modelo,
        max_tokens: MAX_TOKENS_RESPOSTA,
        system: sistema,
        messages: mensagens,
        ...(ferramentas.length ? { tools: ferramentas } : {}),
        ...(COM_ESFORCO.test(p.modelo) ? { output_config: { effort: "low" as const } } : {}),
        ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      });
    } catch (erro) {
      throw erroDoProvedor(erro);
    }
    r.chamadas++;
    const u = resposta.usage;
    r.tokensEntrada += (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    r.tokensSaida += u.output_tokens ?? 0;

    if (resposta.stop_reason === "refusal") {
      r.recusou = true;
      return r;
    }
    const usos = resposta.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (resposta.stop_reason === "tool_use" && usos.length) {
      // Toda a resposta volta como veio (inclusive blocos de raciocínio), e todos os resultados num turno só.
      mensagens.push({ role: "assistant", content: resposta.content });
      const resultados: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const uso of usos) {
        const f = porNome.get(uso.name);
        let conteudo: string;
        let falhou = false;
        try {
          conteudo = f ? await f.executar((uso.input ?? {}) as Record<string, unknown>) : "ferramenta_desconhecida";
          falhou = !f;
        } catch {
          conteudo = "falhou ao executar";
          falhou = true;
        }
        resultados.push({ type: "tool_result", tool_use_id: uso.id, content: conteudo, is_error: falhou });
      }
      mensagens.push({ role: "user", content: resultados });
      continue;
    }
    const texto = resposta.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    r.texto = texto || null;
    return r;
  }
  return r;
}
