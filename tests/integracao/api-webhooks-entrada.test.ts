import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as entrada, OPTIONS as entradaOptions } from "@/app/api/entrada/[token]/route";
import { GET as getContato, PATCH as patchContato } from "@/app/api/v1/contatos/[id]/route";
import { GET as listarContatosApi, POST as criarContatoApi } from "@/app/api/v1/contatos/route";
import { GET as eu } from "@/app/api/v1/eu/route";
import { PATCH as patchNegocio } from "@/app/api/v1/negocios/[id]/route";
import { POST as criarNegocioApi } from "@/app/api/v1/negocios/route";
import { criarChave, revogarChave } from "@/server/api/chaves";
import type { Ctx } from "@/server/crm/base";
import { salvarContato } from "@/server/crm/contatos";
import { semearFunilPadrao } from "@/server/crm/funis";
import { criarLink } from "@/server/entrada/links";
import { processarFila } from "@/server/fila/fila";
import { zerarLimitesParaTestes } from "@/server/http/limite";
import { registrarTarefasAgendadas } from "@/server/tarefas-agendadas";
import { conferirAssinatura } from "@/server/webhooks/assinatura";
import { criarWebhook, reenviarEntrega } from "@/server/webhooks/config";
import { entregar } from "@/server/webhooks/entrega";
import { postarSeguro } from "@/server/webhooks/rede";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";
import { criarEspaco } from "../apoio/dados";

process.env.OPEN_CRM_CHAVE_CIFRA ??= "chave-de-cifra-dos-testes-com-32-caracteres-ou-mais";

let banco: BancoDeTeste;
let ctx: Ctx;

function dado<T>(r: { ok: true; data: T } | { ok: false; error: { code: string } }): T {
  if (!r.ok) throw new Error(`esperava ok, veio ${r.error.code}`);
  return r.data;
}

const api = (caminho: string, chave: string | null, init: { method?: string; body?: unknown } = {}) =>
  new Request(`http://localhost${caminho}`, {
    method: init.method ?? "GET",
    headers: { "content-type": "application/json", ...(chave ? { authorization: `Bearer ${chave}` } : {}) },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(async () => {
  banco = await novoBanco();
  registrarTarefasAgendadas();
  zerarLimitesParaTestes();
  const e = await criarEspaco(banco.db, "Loja");
  await banco.db.transaction().execute((trx) => semearFunilPadrao(trx, e.workspaceId));
  ctx = { workspaceId: e.workspaceId, userId: e.userId, papel: "dono" };
});
afterEach(async () => banco.fechar());

describe("API v1", () => {
  it("sem chave, chave errada e chave revogada: 401 com código fixo; segredo só em hash", async () => {
    expect((await eu(api("/api/v1/eu", null))).status).toBe(401);
    const { id, chave } = dado(await criarChave(ctx, { nome: "n8n" }));
    const linha = await banco.db.selectFrom("chaves_api").selectAll().executeTakeFirstOrThrow();
    expect(chave).not.toContain(linha.segredo_hash);
    expect(JSON.stringify(linha)).not.toContain(chave.split("_").slice(2).join("_"));
    const errada = `${chave.slice(0, -4)}AAAA`;
    const r401 = await eu(api("/api/v1/eu", errada));
    expect(r401.status).toBe(401);
    expect(await r401.json()).toEqual({ error: { code: "nao_autenticado", message: expect.any(String) } });
    const ok = await eu(api("/api/v1/eu", chave));
    expect(await ok.json()).toEqual({ data: { espaco_id: ctx.workspaceId, nome: "Loja" } });
    dado(await revogarChave(ctx, id));
    expect((await eu(api("/api/v1/eu", chave))).status).toBe(401);
  });

  it("cria, lista, lê e atualiza em parte; erros de validação com código e campos", async () => {
    const { chave } = dado(await criarChave(ctx, { nome: "site" }));
    const criado = await criarContatoApi(api("/api/v1/contatos", chave, { method: "POST", body: { nome: "Ana", telefone: "11988887777", etiquetas: ["vip"] } }));
    expect(criado.status).toBe(201);
    const { data } = (await criado.json()) as { data: { id: string } };
    const dup = await criarContatoApi(api("/api/v1/contatos", chave, { method: "POST", body: { nome: "Outra", telefone: "(11) 98888-7777" } }));
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as { error: { code: string } }).error.code).toBe("telefone_em_uso");
    const ruim = await criarContatoApi(api("/api/v1/contatos", chave, { method: "POST", body: { telefone: "11988880000" } }));
    expect(ruim.status).toBe(422);
    expect(await ruim.json()).toMatchObject({ error: { code: "dados_invalidos", campos: ["nome"] } });
    const lista = (await (await listarContatosApi(api("/api/v1/contatos?busca=ana", chave))).json()) as { data: { itens: unknown[] } };
    expect(lista.data.itens).toHaveLength(1);
    const p = await patchContato(api(`/api/v1/contatos/${data.id}`, chave, { method: "PATCH", body: { email: "ANA@X.COM" } }), params(data.id));
    expect(await p.json()).toMatchObject({ data: { nome: "Ana", telefone: "5511988887777", email: "ana@x.com", etiquetas: ["vip"] } });
    const inexistente = await getContato(api("/api/v1/contatos/x", chave), params("00000000-0000-4000-8000-000000000000"));
    expect(inexistente.status).toBe(404);
  });

  it("negócio: cria, move de etapa e perde com motivo pela mesma chamada PATCH", async () => {
    const { chave } = dado(await criarChave(ctx, { nome: "zap" }));
    const etapas = await banco.db.selectFrom("etapas").select("id").where("workspace_id", "=", ctx.workspaceId).orderBy("posicao").execute();
    const n = (await (await criarNegocioApi(api("/api/v1/negocios", chave, { method: "POST", body: { titulo: "Venda", valor: 1500.5 } }))).json()) as { data: { id: string } };
    const sem = await patchNegocio(api("", chave, { method: "PATCH", body: { status: "perdido" } }), params(n.data.id));
    expect(((await sem.json()) as { error: { code: string } }).error.code).toBe("motivo_obrigatorio");
    const r = await patchNegocio(
      api("", chave, { method: "PATCH", body: { etapaId: etapas[1]?.id, status: "perdido", motivo: "Preço" } }),
      params(n.data.id),
    );
    expect(await r.json()).toMatchObject({ data: { valor_centavos: 150050, etapa_id: etapas[1]?.id, status: "perdido", motivo_perda: "Preço" } });
  });

  it("isolamento: a chave de um espaço não enxerga nem mexe no outro", async () => {
    const outro = await criarEspaco(banco.db, "Outro");
    const alheio = dado(await salvarContato({ workspaceId: outro.workspaceId, userId: outro.userId, papel: "dono" }, { nome: "Segredo" }));
    const { chave } = dado(await criarChave(ctx, { nome: "minha" }));
    expect((await getContato(api("", chave), params(alheio.id))).status).toBe(404);
    expect((await patchContato(api("", chave, { method: "PATCH", body: { nome: "X" } }), params(alheio.id))).status).toBe(404);
    const lista = (await (await listarContatosApi(api("/api/v1/contatos", chave))).json()) as { data: { itens: unknown[] } };
    expect(lista.data.itens).toHaveLength(0);
  });

  it("corpo que não é objeto JSON é recusado", async () => {
    const { chave } = dado(await criarChave(ctx, { nome: "x" }));
    const r = await criarContatoApi(
      new Request("http://localhost/api/v1/contatos", { method: "POST", headers: { authorization: `Bearer ${chave}` }, body: "[1,2]" }),
    );
    expect(r.status).toBe(422);
  });
});

describe("webhook de saída", () => {
  let servidor: Server;
  let url: string;
  let recebidos: { corpo: string; cabecalhos: IncomingHttpHeaders }[];
  let respostas: number[];

  beforeAll(async () => {
    servidor = createServer((req, res) => {
      let corpo = "";
      req.on("data", (p) => {
        corpo += p;
      });
      req.on("end", () => {
        recebidos.push({ corpo, cabecalhos: req.headers });
        res.statusCode = respostas.shift() ?? 200;
        res.end("ok");
      });
    });
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/gancho`;
  });
  afterAll(() => new Promise<void>((r) => servidor.close(() => r())));
  beforeEach(() => {
    recebidos = [];
    respostas = [];
    process.env.OPEN_CRM_WEBHOOK_REDE_INTERNA = "1";
  });
  afterEach(() => {
    delete process.env.OPEN_CRM_WEBHOOK_REDE_INTERNA;
  });

  it("anti-SSRF: sem liberar a rede interna, endereço local é recusado ao salvar e ao enviar", async () => {
    delete process.env.OPEN_CRM_WEBHOOK_REDE_INTERNA;
    const r = await criarWebhook(ctx, { nome: "x", url, eventos: ["contato.criado"] });
    expect(r.ok ? "ok" : r.error.code).toBe("url_webhook_invalida");
    for (const alvo of ["https://127.0.0.1/x", "https://[::1]/x", "https://169.254.169.254/latest", "https://10.0.0.5/x", "https://localhost/x"]) {
      expect(await postarSeguro(alvo, "{}", {}, false)).toMatchObject({ ok: false, status: null });
    }
    expect(recebidos).toHaveLength(0);
  });

  it("entrega assinada com o segredo mostrado na criação, com corpo e cabeçalhos do contrato", async () => {
    const { segredo } = dado(await criarWebhook(ctx, { nome: "n8n", url, eventos: ["contato.criado"] }));
    const contato = dado(await salvarContato(ctx, { nome: "Ana", telefone: "11988887777" }));
    await processarFila(new Date(Date.now() + 1000));
    await processarFila(new Date(Date.now() + 1000));
    expect(recebidos).toHaveLength(1);
    const [rec] = recebidos;
    if (!rec) throw new Error("nada recebido");
    expect(rec.cabecalhos["x-opencrm-evento"]).toBe("contato.criado");
    expect(conferirAssinatura(segredo, rec.corpo, String(rec.cabecalhos["x-opencrm-assinatura"]), Math.floor(Date.now() / 1000))).toBe(true);
    expect(JSON.parse(rec.corpo)).toMatchObject({ evento: "contato.criado", espaco_id: ctx.workspaceId, dados: { contato: { id: contato.id, nome: "Ana" } } });
    const guardado = await banco.db.selectFrom("webhooks_saida").select("segredo_cifrado").executeTakeFirstOrThrow();
    expect(guardado.segredo_cifrado).not.toContain(segredo);
  });

  it("reentrega depois de erro, com o mesmo id de entrega; desiste no limite e conta a falha", async () => {
    dado(await criarWebhook(ctx, { nome: "n8n", url, eventos: ["contato.criado"] }));
    respostas = [500];
    dado(await salvarContato(ctx, { nome: "Bia" }));
    await processarFila(new Date(Date.now() + 1000));
    await processarFila(new Date(Date.now() + 1000));
    let e = await banco.db.selectFrom("webhook_entregas").selectAll().executeTakeFirstOrThrow();
    expect([e.status, e.tentativas, e.ultimo_http]).toEqual(["pendente", 1, 500]);
    await processarFila(new Date(Date.now() + 3 * 60_000));
    e = await banco.db.selectFrom("webhook_entregas").selectAll().executeTakeFirstOrThrow();
    expect([e.status, e.tentativas]).toEqual(["entregue", 2]);
    expect(recebidos.map((r) => r.cabecalhos["x-opencrm-entrega"])).toEqual([e.id, e.id]);

    respostas = [503];
    await banco.db.updateTable("webhook_entregas").set({ status: "pendente" }).execute();
    await expect(entregar({ id: 1, workspaceId: ctx.workspaceId, tipo: "webhook.entregar", dados: { entregaId: e.id }, tentativas: 8 })).rejects.toThrow(/desistiu/);
    e = await banco.db.selectFrom("webhook_entregas").selectAll().executeTakeFirstOrThrow();
    expect(e.status).toBe("falhou");
    const w = await banco.db.selectFrom("webhooks_saida").select("falhas_seguidas").executeTakeFirstOrThrow();
    expect(w.falhas_seguidas).toBe(1);
    dado(await reenviarEntrega(ctx, e.id));
    await processarFila(new Date(Date.now() + 1000));
    e = await banco.db.selectFrom("webhook_entregas").selectAll().executeTakeFirstOrThrow();
    expect(e.status).toBe("entregue");
  });
});

describe("link de entrada de lead", () => {
  const pedido = (token: string, corpo: string, tipo: string) =>
    new Request(`http://localhost/api/entrada/${token}`, { method: "POST", headers: { "content-type": tipo }, body: corpo });
  const tk = (token: string) => ({ params: Promise.resolve({ token }) });

  it("cria contato e negócio na etapa do link; o mesmo telefone acha o mesmo contato", async () => {
    const etapa = await banco.db.selectFrom("etapas").select(["id", "funil_id"]).where("workspace_id", "=", ctx.workspaceId).orderBy("posicao").executeTakeFirstOrThrow();
    const { token } = dado(await criarLink(ctx, { nome: "Site", origem: "site", etapaId: etapa.id }));
    const r = await entrada(pedido(token, JSON.stringify({ name: "Ana", phone: "11988887777", utm_source: "google" }), "application/json"), tk(token));
    expect(r.status).toBe(201);
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    expect(await r.json()).toEqual({ ok: true }); // nada que revele se o contato já existia
    const contatoCriado = await banco.db.selectFrom("contatos").select("id").executeTakeFirstOrThrow();
    const negocio = await banco.db.selectFrom("negocios").select(["etapa_id", "contato_id"]).executeTakeFirstOrThrow();
    expect(negocio).toEqual({ etapa_id: etapa.id, contato_id: contatoCriado.id });
    const de_novo = await entrada(pedido(token, "nome=Ana+Lima&telefone=%2811%29+98888-7777", "application/x-www-form-urlencoded"), tk(token));
    expect(de_novo.status).toBe(200);
    expect(await banco.db.selectFrom("contatos").selectAll().execute()).toHaveLength(1);
    expect(await banco.db.selectFrom("negocios").selectAll().execute()).toHaveLength(1);
    const contato = await banco.db.selectFrom("contatos").select("origem").executeTakeFirstOrThrow();
    expect(contato.origem).toBe("google");
  });

  it("formulário com página de obrigado redireciona; robô e token errado não gravam", async () => {
    const { token } = dado(await criarLink(ctx, { nome: "LP", urlObrigado: "https://exemplo.com/obrigado" }));
    const r = await entrada(pedido(token, "email=lead%40exemplo.com", "application/x-www-form-urlencoded"), tk(token));
    expect([r.status, r.headers.get("location")]).toEqual([303, "https://exemplo.com/obrigado"]);
    await entrada(pedido(token, "email=robo%40exemplo.com&_site=http%3A%2F%2Fspam", "application/x-www-form-urlencoded"), tk(token));
    expect(await banco.db.selectFrom("contatos").select("email").execute()).toEqual([{ email: "lead@exemplo.com" }]);
    const falso = "A".repeat(32);
    expect((await entrada(pedido(falso, "{}", "application/json"), tk(falso))).status).toBe(404);
    const vazio = await entrada(pedido(token, JSON.stringify({ nome: "Sem contato" }), "application/json"), tk(token));
    expect(vazio.status).toBe(422);
    expect((await entradaOptions()).status).toBe(204);
  });

  it("limite por visitante: o IP vem da direita do x-forwarded-for, inventar o começo não escapa", async () => {
    const { token } = dado(await criarLink(ctx, { nome: "LP" }));
    let ultimo = 0;
    for (let i = 0; i < 21; i++) {
      const p = new Request(`http://localhost/api/entrada/${token}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": `10.9.${i}.1, 203.0.113.7, 127.0.0.1` },
        body: JSON.stringify({ email: `l${i}@x.com` }),
      });
      ultimo = (await entrada(p, tk(token))).status;
    }
    expect(ultimo).toBe(429);
  });
});
