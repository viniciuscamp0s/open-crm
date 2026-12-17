import "server-only";
import type { PedidoIA, RespostaIA } from "./ia";
import { ErroDoProvedor, MAX_RODADAS, MAX_TOKENS_RESPOSTA, TEMPO_LIMITE_MS } from "./ia";

// Provedor OpenAI, pela API de chat completions com ferramentas (chamada HTTP direta, sem dependência a
// mais). Mesmo contrato do provedor Anthropic: laço de ferramentas, tokens somados, recusa sinalizada.

const URL_OPENAI = "https://api.openai.com/v1/chat/completions";
const URL_GROQ = "https://api.groq.com/openai/v1/chat/completions";
const TETO_RESPOSTA = 2 * 1024 * 1024;

type MensagemOpenAI = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
};

type RespostaOpenAI = {
  choices?: {
    finish_reason?: string;
    message?: {
      content?: string | null;
      refusal?: string | null;
      tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
    };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

async function chamar(url: string, chave: string, corpo: unknown): Promise<RespostaOpenAI> {
  let resposta: Response;
  try {
    resposta = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${chave}` },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch {
    throw new ErroDoProvedor(null, true);
  }
  if (!resposta.ok) {
    await resposta.body?.cancel();
    throw new ErroDoProvedor(resposta.status, resposta.status === 429 || resposta.status >= 500);
  }
  const texto = await resposta.text();
  if (texto.length > TETO_RESPOSTA) throw new ErroDoProvedor(resposta.status, false);
  return JSON.parse(texto) as RespostaOpenAI;
}

async function conversarCompativel(p: PedidoIA, url: string, groq: boolean): Promise<RespostaIA> {
  const sistema = [p.sistemaFixo, p.sistemaVariavel].filter((t) => t.trim()).join("\n\n");
  const mensagens: MensagemOpenAI[] = [
    { role: "system", content: sistema },
    ...p.turnos.map((t): MensagemOpenAI => ({ role: t.papel === "contato" ? "user" : "assistant", content: t.texto })),
  ];
  const ferramentas = p.ferramentas.map((f) => ({
    type: "function" as const,
    function: { name: f.nome, description: f.descricao, parameters: f.parametros },
  }));
  const porNome = new Map(p.ferramentas.map((f) => [f.nome, f]));
  const r: RespostaIA = { texto: null, tokensEntrada: 0, tokensSaida: 0, chamadas: 0, recusou: false };

  for (let rodada = 0; rodada < MAX_RODADAS; rodada++) {
    const resposta = await chamar(url, p.chave, {
      model: p.modelo,
      messages: mensagens,
      ...(ferramentas.length ? { tools: ferramentas } : {}),
      ...(groq && ferramentas.length ? { tool_choice: "auto" } : {}),
      max_completion_tokens: MAX_TOKENS_RESPOSTA,
    });
    r.chamadas++;
    r.tokensEntrada += resposta.usage?.prompt_tokens ?? 0;
    r.tokensSaida += resposta.usage?.completion_tokens ?? 0;
    const escolha = resposta.choices?.[0];
    const msg = escolha?.message;
    if (!msg) return r;
    if (msg.refusal) {
      r.recusou = true;
      return r;
    }
    if (msg.tool_calls?.length) {
      mensagens.push({ role: "assistant", content: msg.content ?? null, tool_calls: msg.tool_calls });
      for (const chamada of msg.tool_calls) {
        const f = porNome.get(chamada.function.name);
        let conteudo: string;
        try {
          const entrada = JSON.parse(chamada.function.arguments || "{}") as Record<string, unknown>;
          conteudo = f ? await f.executar(entrada) : "ferramenta_desconhecida";
        } catch {
          conteudo = "falhou ao executar";
        }
        mensagens.push({ role: "tool", tool_call_id: chamada.id, content: conteudo });
      }
      continue;
    }
    r.texto = msg.content?.trim() || null;
    return r;
  }
  return r;
}

export const conversarOpenAI = (p: PedidoIA): Promise<RespostaIA> => conversarCompativel(p, URL_OPENAI, false);
export const conversarGroq = (p: PedidoIA): Promise<RespostaIA> => conversarCompativel(p, URL_GROQ, true);
