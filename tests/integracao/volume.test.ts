import { afterAll, beforeAll, expect, it } from "vitest";
import { FILTROS_VAZIOS } from "@/lib/quadro/filtros";
import type { Ctx } from "@/server/crm/base";
import { carregarMaisCartoes, carregarQuadro } from "@/server/crm/quadro";
import { carregarSaude } from "@/server/crm/saude";
import { versaoDoEspaco } from "@/server/versao";
import {
  abrirConversa,
  listarConversas,
  mensagensAnteriores,
  sincronizarConversa,
} from "@/server/whatsapp/conversas";
import { type BancoDeTeste, novoBanco } from "../apoio/banco";
import { dado, espacoComFunil } from "../apoio/leads";

// Volume: 5.000 leads (4.000 numa etapa só) e 50.000 mensagens. O que se prova é quanto a tela recebe e que a
// busca lê o índice, não a tabela; o relógio tem teto folgado, só para acusar volta à leitura inteira.

const LEADS = 5000;
const TETO_MS = 2000;
let banco: BancoDeTeste;
let ctx: Ctx;
const medidas: string[] = [];

async function medir<T>(nome: string, fn: () => Promise<T>): Promise<T> {
  await fn();
  const tempos: number[] = [];
  let r!: T;
  for (let i = 0; i < 3; i++) {
    const inicio = performance.now();
    r = await fn();
    tempos.push(performance.now() - inicio);
  }
  const mediana = tempos.sort((a, b) => a - b)[1] ?? 0;
  medidas.push(`${nome}: ${Math.round(mediana)} ms, ${Math.round(JSON.stringify(r).length / 1024)} KB`);
  expect(mediana, nome).toBeLessThan(TETO_MS);
  return r;
}

beforeAll(async () => {
  banco = await novoBanco();
  ctx = await espacoComFunil(banco);
  const ws = ctx.workspaceId;
  await banco.pglite.exec(`
    insert into contatos (workspace_id, nome, nome_busca, telefone, etiquetas)
      select '${ws}', 'Lead ' || i, 'lead ' || i, '5511' || (900000000 + i), array['tag' || (i % 8)] from generate_series(1, ${LEADS}) i;
    insert into negocios (workspace_id, titulo, valor_centavos, funil_id, etapa_id, contato_id, posicao)
      select '${ws}', 'Negocio ' || c.nome, 10000, f.id,
        (select id from etapas where funil_id = f.id order by posicao offset (case when right(c.telefone, 1) in ('0', '1') then 1 else 0 end) limit 1),
        c.id, row_number() over (order by c.telefone) * 1024
      from contatos c, funis f where f.workspace_id = '${ws}' and f.padrao;
    insert into conversas (workspace_id, contato_id, jid, ultima_previa, ultima_mensagem_em, ultima_entrada_em)
      select workspace_id, id, telefone || '@s.whatsapp.net', 'oi', date '2026-01-01' + (right(telefone, 4)::int / 3) * interval '1 minute', now() from contatos;
    insert into mensagens (workspace_id, conversa_id, direcao, autor, texto, status, criado_em)
      select v.workspace_id, v.id, 'entrada', 'contato', 'mensagem ' || g || ' sobre orcamento de ' || left(v.jid, 13), 'recebida', date '2026-01-01' + g * interval '1 minute'
      from conversas v, generate_series(1, 10) g;
    insert into mensagens (workspace_id, conversa_id, direcao, autor, texto, status)
      select workspace_id, id, 'entrada', 'contato', 'Vocês instalam claraboia?', 'recebida' from conversas where jid like '5511900000007%';
    analyze;`);
}, 90_000);
afterAll(async () => {
  if (process.env.MEDIDAS) (await import("node:fs")).writeFileSync(process.env.MEDIDAS, medidas.join("\n"));
  await banco.fechar();
});

const leituras = async () => {
  await banco.pglite.exec("select pg_stat_force_next_flush()");
  const { rows } = await banco.pglite.query<{ indice: number; inteira: number }>(`select
    (select idx_scan from pg_stat_user_indexes where indexrelname = 'mensagens_texto_trgm_idx') as indice,
    (select seq_scan from pg_stat_user_tables where relname = 'mensagens') as inteira`);
  return rows[0]!;
};

it("o quadro traz 30 por coluna com o total certo, e carregar mais percorre a etapa sem pular nem repetir", async () => {
  const q = dado(await medir("quadro", () => carregarQuadro(ctx, null)));
  expect(q.colunas.map((c) => [c.cartoes.length, c.total])).toEqual([
    [30, 4000],
    [30, 1000],
    ...q.colunas.slice(2).map(() => [0, 0]),
  ]);
  expect(q.colunas[0]?.somaCentavos).toBe(40_000_000);
  const vistos = new Set(q.colunas[1]!.cartoes.map((c) => c.id));
  let cursor = q.colunas[1]!.proximo;
  let paginas = 1;
  while (cursor) {
    const mais = dado(
      await carregarMaisCartoes(ctx, { etapaId: q.colunas[1]!.etapa.id, cursor, filtros: FILTROS_VAZIOS }),
    );
    for (const c of mais.cartoes) vistos.add(c.id);
    cursor = mais.proximo;
    paginas++;
  }
  expect([vistos.size, paginas]).toEqual([1000, Math.ceil(1000 / 30)]);
});

it("a busca por palavra da mensagem acha 1 em 50.001 pelo índice, sem ler a tabela", async () => {
  const antes = await leituras();
  const caixa = dado(
    await medir("busca por mensagem na caixa", () => listarConversas(ctx, { busca: "claraboia" })),
  );
  const quadro = dado(
    await medir("busca por mensagem no quadro", () =>
      carregarQuadro(ctx, null, { filtros: { ...FILTROS_VAZIOS, busca: "claraboia" } }),
    ),
  );
  const depois = await leituras();
  expect(caixa.itens.map((i) => i.nome)).toEqual(["Lead 7"]);
  expect(quadro.colunas.flatMap((c) => c.cartoes.map((x) => x.contato_nome))).toEqual(["Lead 7"]);
  expect(Number(depois.indice)).toBeGreaterThan(Number(antes.indice));
  expect(Number(depois.inteira)).toBe(Number(antes.inteira));
});

it("a caixa pagina as 5.000 conversas com horas repetidas sem pular nem repetir", async () => {
  await medir("lista de conversas", () => listarConversas(ctx));
  await medir("busca por telefone na caixa", () => listarConversas(ctx, { busca: "4321" }));
  const vistos: string[] = [];
  let pagina = dado(await listarConversas(ctx));
  for (;;) {
    vistos.push(...pagina.itens.map((i) => i.id));
    if (!pagina.proximo) break;
    pagina = dado(await listarConversas(ctx, { cursor: pagina.proximo }));
  }
  expect([vistos.length, new Set(vistos).size]).toEqual([LEADS, LEADS]);
});

it("saúde, versão e conversa aberta seguem leves; mensagens anteriores não pulam", async () => {
  const f = dado(await carregarQuadro(ctx, null)).funilId;
  expect(dado(await medir("saúde do funil", () => carregarSaude(ctx, f))).total).toBe(LEADS);
  await medir("pergunta 'mudou algo?'", () => versaoDoEspaco(ctx));
  const id = dado(await listarConversas(ctx, { busca: "lead 4999" })).itens[0]!.id;
  await banco.pglite.exec(`insert into mensagens (workspace_id, conversa_id, direcao, autor, texto, status, criado_em)
    select '${ctx.workspaceId}', '${id}', 'entrada', 'contato', 'm' || g, 'recebida', date '2026-02-01' + (g / 4) * interval '1 minute' from generate_series(1, 140) g`);
  const aberta = dado(await medir("abrir conversa", () => abrirConversa(ctx, id)));
  await medir("conversa sem novidade", () =>
    sincronizarConversa(ctx, { conversaId: id, versao: aberta.versao }),
  );
  const ids = aberta.mensagens.map((m) => m.id);
  let mais = aberta.temAnteriores;
  while (mais) {
    const p = dado(await mensagensAnteriores(ctx, { conversaId: id, antesDe: ids[0] }));
    ids.unshift(...p.mensagens.map((m) => m.id));
    mais = p.temAnteriores;
  }
  expect([ids.length, new Set(ids).size]).toEqual([150, 150]);
});
