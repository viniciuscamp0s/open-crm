// Teste da conferência a 390 px (ferramentas/conferir-390.mjs): decisão pura, argumentos e uma volta real no Edge.
// Rodar: node --test ferramentas/conferir-390.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { achados, achadosRolagem, conferir, lerArgumentos } from './conferir-390.mjs';

const limpa = { innerWidth: 390, docScrollWidth: 390, bodyScrollWidth: 390, cortados: [], vazando: [], alvos: [], numeros: [] };
const tipos = (l) => l.map((a) => a.tipo);

test('achados: rolagem horizontal, alvo, número e texto cortado', () => {
  assert.deepEqual(achados(limpa, { largura: 390 }), []);
  assert.deepEqual(tipos(achados({ ...limpa, docScrollWidth: 600 }, { largura: 390 })), ['rolagem-horizontal']);
  const pequeno = { ...limpa, alvos: [{ seletor: 'a', texto: 'x', largura: 40, altura: 40 }] };
  assert.deepEqual(tipos(achados(pequeno, { largura: 390 })), ['alvo-pequeno']);
  assert.deepEqual(achados(pequeno, { largura: 1440 }), []);
  assert.deepEqual(achados({ ...limpa, alvos: [{ seletor: 'a', texto: 'x', largura: 44, altura: 44 }] }, { largura: 390 }), []);
  assert.deepEqual(tipos(achados({ ...limpa, numeros: [{ seletor: 'span', trecho: 'R$ 1', linhas: 2 }] }, { largura: 390 })), ['numero-partido']);
  assert.deepEqual(tipos(achados({ ...limpa, cortados: [{ seletor: 'p', texto: 't', scrollWidth: 500, clientWidth: 300, overflowX: 'hidden' }] }, { largura: 390 })), ['texto-cortado']);
  assert.deepEqual(tipos(achados({ ...limpa, vazando: [{ seletor: 'p', texto: 't', direita: 600 }] }, { largura: 390 })), ['texto-cortado']);
});

test('achados: no máximo 15 por tipo, com o total', () => {
  const alvos = Array.from({ length: 20 }, (_, i) => ({ seletor: `a${i}`, texto: '', largura: 10, altura: 10 }));
  const r = achados({ ...limpa, alvos }, { largura: 390 });
  assert.equal(r.length, 15);
  assert.equal(r[0].total, 20);
});

test('lerArgumentos: url, cookies, senha por variável e esquemas recusados', () => {
  const a = lerArgumentos(['https://exemplo.com/x', '--cookie', 'a=1', '--cookie', 'b=2=3', '--senha-env', 'MINHA', '--login', 'https://exemplo.com/l', '--email', 'e@exemplo.com', '--saida', 'pasta', '--espera', '200']);
  assert.equal(a.url, 'https://exemplo.com/x');
  assert.deepEqual(a.cookies, [{ nome: 'a', valor: '1' }, { nome: 'b', valor: '2=3' }]);
  assert.equal(a.senhaEnv, 'MINHA');
  assert.equal(a.saida, 'pasta');
  assert.equal(a.espera, 200);
  assert.throws(() => lerArgumentos(['file:///c:/x.html']), /http/);
  assert.throws(() => lerArgumentos(['javascript:alert(1)']), /http/);
  assert.throws(() => lerArgumentos(['https://exemplo.com', '--senha', 'abc']), /--senha-env/);
  assert.throws(() => lerArgumentos(['https://exemplo.com', '--login', 'https://exemplo.com/l']), /--email/);
  assert.equal(lerArgumentos(['--help']).ajuda, true);
});

test('achadosRolagem: cena travada, rolagem horizontal no meio, fonte e rolagem parada', () => {
  const p = (pct, scrollY, hash, extra = {}) => ({ pct, scrollY, hash, innerWidth: 390, docScrollWidth: 390, fontesComErro: [], ...extra });
  assert.deepEqual(achadosRolagem([p(0, 0, 'a'), p(50, 900, 'b'), p(100, 1800, 'c')]), []);
  const r = achadosRolagem([p(0, 0, 'a'), p(50, 900, 'a'), p(100, 1800, 'c', { docScrollWidth: 520, fontesComErro: ['Inter'] })]);
  assert.deepEqual(tipos(r), ['cena-travada', 'rolagem-horizontal-no-meio', 'fonte-falhou']);
  assert.match(r[0].detalhe, /0% a 50%/);
  assert.deepEqual(tipos(achadosRolagem([p(0, 0, 'a'), p(50, 0, 'a'), p(100, 0, 'a')])), ['rolagem-nao-andou']);
  assert.deepEqual(achadosRolagem([p(0, 0, 'a', { docScrollWidth: 520 })]), [], 'só no topo: já é a rolagem-horizontal da medição parada');
});

test('lerArgumentos: --rolagem com e sem número', () => {
  assert.equal(lerArgumentos(['https://exemplo.com']).rolagem, 0);
  assert.equal(lerArgumentos(['https://exemplo.com', '--rolagem']).rolagem, 10);
  assert.equal(lerArgumentos(['https://exemplo.com', '--rolagem', '4', '--espera', '100']).rolagem, 4);
  assert.throws(() => lerArgumentos(['https://exemplo.com', '--rolagem', '1']), /2 a 40/);
});

const NAVEGADOR = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((c) => fs.existsSync(c));

const CABECA = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style></head><body>';
const RUIM = `${CABECA}<div style="width:600px;background:#eee">Largura fixa de seiscentos pixels</div><a href="#" style="display:block;width:20px;height:20px;background:#00f"></a><span style="display:inline-block;width:40px">R$ 1.234,56</span></body></html>`;
const ALTA = (corpo) => `${CABECA}${corpo}${Array.from({ length: 8 }, (_, i) => `<section style="height:600px;background:hsl(${i * 40},60%,60%)"><h2>Seção ${i + 1}</h2></section>`).join('')}</body></html>`;
const BOA = `${CABECA}<h1>Tela limpa</h1><button style="width:120px;height:48px">Entrar</button></body></html>`;

test('ponta a ponta no navegador real', { timeout: 120_000 }, async (t) => {
  if (!NAVEGADOR) return t.skip('sem Edge nem Chrome');
  const servidor = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (req.url.startsWith('/travada')) res.end(ALTA('<div style="position:fixed;inset:0;background:#111;z-index:9"></div>'));
    else if (req.url.startsWith('/rola')) res.end(ALTA(''));
    else res.end(req.url.startsWith('/ok') ? BOA : RUIM);
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    const saida = fs.mkdtempSync(path.join(os.tmpdir(), 'c390-teste-'));
    const ruim = await conferir({ url: `${base}/`, saida, espera: 200 });
    const por = (l, tema) => ruim.relatorio.rodadas.find((r) => r.largura === l && r.tema === tema);
    for (const tema of ['claro', 'escuro']) {
      const t390 = tipos(por(390, tema).achados);
      for (const tipo of ['rolagem-horizontal', 'texto-cortado', 'alvo-pequeno', 'numero-partido']) assert.ok(t390.includes(tipo), `${tipo} a 390 ${tema}: ${t390}`);
      assert.ok(!tipos(por(1440, tema).achados).includes('alvo-pequeno'));
    }
    for (const f of ['390-claro', '390-escuro', '1440-claro', '1440-escuro']) assert.ok(fs.existsSync(path.join(saida, `${f}.png`)), f);
    assert.ok(!/senha/i.test(fs.readFileSync(path.join(saida, 'relatorio.json'), 'utf8')));
    const ok = await conferir({ url: `${base}/ok`, saida: fs.mkdtempSync(path.join(os.tmpdir(), 'c390-teste-')), espera: 200 });
    assert.equal(ok.totalAchados, 0, JSON.stringify(ok.relatorio.rodadas.map((r) => r.achados)));
    const travada = await conferir({ url: `${base}/travada`, saida: fs.mkdtempSync(path.join(os.tmpdir(), 'c390-teste-')), espera: 200, rolagem: 3 });
    for (const r of travada.relatorio.rodadas) assert.ok(tipos(r.achados).includes('cena-travada'), `${r.largura} ${r.tema}: ${tipos(r.achados)}`);
    const rola = await conferir({ url: `${base}/rola`, saida: fs.mkdtempSync(path.join(os.tmpdir(), 'c390-teste-')), espera: 200, rolagem: 3 });
    assert.equal(rola.totalAchados, 0, JSON.stringify(rola.relatorio.rodadas.map((r) => r.achados)));
    assert.equal(rola.relatorio.rodadas[0].paradas.length, 4);
  } finally {
    servidor.close();
  }
});
