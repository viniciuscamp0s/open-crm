import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { estadoDaConexao, lerMensagem, mensagensDoEvento, nomeDoEvento } from "@/lib/whatsapp/evento";
import { sistema } from "@/server/db/contexto";
import { log } from "@/server/log";
import { CABECALHO_WEBHOOK } from "@/server/whatsapp/evolution";
import { registrarMensagem } from "@/server/whatsapp/entrada";

// Webhook da Evolution API (docs/canais.md). Cada espaço tem a sua instância e o seu segredo; a Evolution
// manda o segredo no cabeçalho x-open-crm-webhook. Instância desconhecida e segredo errado recebem a
// mesma resposta (401), e a comparação é em tempo constante. Corpo com teto de 1 MB.
export const dynamic = "force-dynamic";

const TETO_CORPO = 1024 * 1024;
const INSTANCIA = /^[a-z0-9-]{6,60}$/;

const resposta = (status: number, code: string) =>
  NextResponse.json(status === 200 ? { ok: true } : { error: { code } }, { status });

function mesmoSegredo(recebido: string, hashGuardado: string): boolean {
  const a = createHash("sha256").update(recebido).digest();
  const b = Buffer.from(hashGuardado, "hex");
  return b.length === a.length && timingSafeEqual(a, b) && recebido.length > 0;
}

async function lerCorpo(request: Request): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > TETO_CORPO) return null;
  const leitor = request.body?.getReader();
  if (!leitor) return "";
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > TETO_CORPO) {
      await leitor.cancel();
      return null;
    }
    partes.push(value);
  }
  return Buffer.concat(partes).toString("utf8");
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ instancia: string }> },
): Promise<NextResponse> {
  const requestId = request.headers.get("x-request-id") ?? undefined;
  const { instancia } = await params;
  const segredo = request.headers.get(CABECALHO_WEBHOOK) ?? "";
  const canal = INSTANCIA.test(instancia)
    ? await sistema()
        .selectFrom("canais_whatsapp")
        .select(["workspace_id", "segredo_webhook_hash"])
        .where("instancia", "=", instancia)
        .executeTakeFirst()
    : undefined;
  // Sem canal, compara com um hash qualquer: o tempo da resposta não revela se a instância existe.
  const autenticado = mesmoSegredo(segredo, canal?.segredo_webhook_hash ?? "0".repeat(64)) && !!canal;
  if (!canal || !autenticado) {
    log.aviso("whatsapp", "webhook_recusado", { instancia: instancia.slice(0, 60), requestId });
    return resposta(401, "nao_autenticado");
  }

  const bruto = await lerCorpo(request);
  if (bruto === null) return resposta(413, "arquivo_grande");
  let corpo: { event?: unknown; data?: unknown };
  try {
    corpo = JSON.parse(bruto || "{}");
  } catch {
    return resposta(400, "dados_invalidos");
  }

  const workspaceId = canal.workspace_id;
  const evento = nomeDoEvento(corpo.event);
  try {
    await sistema()
      .updateTable("canais_whatsapp")
      .set({ ultimo_evento_em: new Date() })
      .where("workspace_id", "=", workspaceId)
      .execute();
    if (evento === "connection.update") {
      const estado = estadoDaConexao(corpo.data);
      if (estado) {
        await sistema()
          .updateTable("canais_whatsapp")
          .set({ estado })
          .where("workspace_id", "=", workspaceId)
          .execute();
      }
    } else if (evento === "messages.upsert") {
      for (const item of mensagensDoEvento(corpo.data)) {
        const leitura = lerMensagem(item);
        if (!leitura.ok) {
          log.debug("whatsapp", "evento_ignorado", { workspaceId, motivo: leitura.motivo, requestId });
          continue;
        }
        await registrarMensagem(workspaceId, leitura.mensagem);
      }
    }
    return resposta(200, "ok");
  } catch (erro) {
    // 500 faz a Evolution tentar de novo; a gravação é idempotente pelo id da mensagem.
    log.erro("whatsapp", "webhook_falhou", erro, { workspaceId, evento, requestId });
    return resposta(500, "falha_interna");
  }
}
