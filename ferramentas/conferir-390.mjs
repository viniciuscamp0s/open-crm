// CONFERÊNCIA DE TELA A 390 PX — sem IA e sem dependência (02/12/2026). Dirige o Microsoft Edge (ou o Chrome) pelo
// Chrome DevTools Protocol, com o WebSocket global do Node, e mede a tela em 4 rodadas: 390 e 1440 de largura,
// claro e escuro. Acusa rolagem horizontal, texto cortado, alvo de toque abaixo de 44 px (só no celular) e número
// partido em duas linhas. Por quê: a conferência a 390 px feita à mão gastava respostas da sessão e deixava defeito passar.
// Uso: node ferramentas/conferir-390.mjs <url> [--login <urlDoLogin> --email <email> --senha-env <VARIAVEL>]
//        [--cookie nome=valor]... [--saida <pasta>] [--espera <ms>] [--navegador <exe>]
// Saída: <saida>/relatorio.json, um PNG por rodada e um resumo no terminal. Exit 0 sem achado, 1 com achado, 2 erro.
// A senha só vem por variável de ambiente (--senha-env) e nunca é impressa nem gravada. Teste: ferramentas/conferir-390.test.mjs
// --rolagem [n]: página animada por rolagem (LP com GSAP/ScrollTrigger, Lenis, scroll-world) é conferida também em n+1 paradas de 0 a 100% da altura (padrão 10, ou seja 11 paradas), com um print por parada:
// acusa cena travada (a rolagem andou e a tela ficou idêntica: cena fixada que não anima, preloader que não sai),
// rolagem horizontal que só aparece no meio da página e fonte que falhou ao carregar. Ideia do scrollshot.mjs do
// scrolltide/ai-studio-skill (MIT), reescrita do zero aqui; crédito no CREDITOS.md.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { achados, achadosRolagem, medirNaPagina, medirParadaNaPagina, rolarNaPagina } from './conferir-390-pagina.mjs';

export { achados, achadosRolagem };

const NAVEGADORES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];
const RODADAS = [
  { largura: 390, altura: 844, mobile: true, fator: 2 },
  { largura: 1440, altura: 900, mobile: false, fator: 1 },
];
const TEMAS = ['claro', 'escuro'];

export const USO = `Uso: node ferramentas/conferir-390.mjs <url> [--login <urlDoLogin> --email <email> --senha-env <VARIAVEL>]
       [--cookie nome=valor]... [--saida <pasta>] [--espera <ms>] [--navegador <exe>] [--rolagem [paradas]]
Mede a tela a 390 e 1440 px, em claro e escuro: rolagem horizontal, texto cortado, alvo de toque < 44 px (celular) e número partido.
A senha só vem por variável de ambiente (--senha-env). --rolagem confere também de 0 a 100% da rolagem (padrão 10 intervalos): cena travada, rolagem horizontal no meio e fonte que falhou.
Exit 0 sem achado, 1 com achado, 2 erro de uso ou de ambiente.`;

export function lerArgumentos(argv) {
  const a = { url: null, login: null, email: null, senhaEnv: null, cookies: [], saida: null, espera: 1500, navegador: null, rolagem: 0, ajuda: false };
  const valor = (i, nome) => {
    if (i + 1 >= argv.length) throw new Error(`${nome} pede um valor`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--help' || x === '-h') a.ajuda = true;
    else if (x === '--senha' || x.startsWith('--senha=')) throw new Error('senha direta no argumento não é aceita: use --senha-env <NOME_DA_VARIAVEL>');
    else if (x === '--login') a.login = valor(i++, x);
    else if (x === '--email') a.email = valor(i++, x);
    else if (x === '--senha-env') a.senhaEnv = valor(i++, x);
    else if (x === '--saida') a.saida = valor(i++, x);
    else if (x === '--navegador') a.navegador = valor(i++, x);
    else if (x === '--rolagem') {
      const prox = argv[i + 1];
      if (prox !== undefined && /^\d+$/.test(prox)) { a.rolagem = Number(prox); i++; } else a.rolagem = 10;
      if (a.rolagem < 2 || a.rolagem > 40) throw new Error('--rolagem pede de 2 a 40 intervalos');
    }
    else if (x === '--espera') {
      a.espera = Number(valor(i++, x));
      if (!Number.isFinite(a.espera) || a.espera < 0) throw new Error('--espera pede um número de milissegundos');
    } else if (x === '--cookie') {
      const c = valor(i++, x);
      const p = c.indexOf('=');
      if (p < 1) throw new Error('--cookie pede nome=valor');
      a.cookies.push({ nome: c.slice(0, p), valor: c.slice(p + 1) });
    } else if (x.startsWith('--')) throw new Error(`opção desconhecida: ${x}`);
    else if (!a.url) a.url = x;
    else throw new Error(`argumento a mais: ${x}`);
  }
  if (a.ajuda) return a;
  if (!a.url) throw new Error('falta a url');
  for (const [nome, u] of [['url', a.url], ['--login', a.login]]) {
    if (!u) continue;
    let p;
    try { p = new URL(u); } catch { throw new Error(`${nome} não é uma url válida`); }
    if (p.protocol !== 'http:' && p.protocol !== 'https:') throw new Error(`${nome}: só http: e https: são aceitos`);
  }
  if (a.login && (!a.email || !a.senhaEnv)) throw new Error('--login pede --email e --senha-env');
  return a;
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function acharNavegador(explicito) {
  if (explicito) return fs.existsSync(explicito) ? explicito : null;
  return NAVEGADORES.find((c) => fs.existsSync(c)) ?? null;
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.prox = 1;
    this.pend = new Map();
    this.ouvintes = [];
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.pend.has(m.id)) {
        const { ok, falha } = this.pend.get(m.id);
        this.pend.delete(m.id);
        if (m.error) falha(new Error(`${m.error.message}`.slice(0, 200)));
        else ok(m.result);
      } else if (m.method) for (const o of this.ouvintes) o(m);
    });
  }
  enviar(metodo, params = {}) {
    const id = this.prox++;
    return new Promise((ok, falha) => {
      this.pend.set(id, { ok, falha });
      this.ws.send(JSON.stringify({ id, method: metodo, params }));
    });
  }
  // espera um evento (ou o limite de tempo, sem erro) — arma antes de navegar
  esperarEvento(metodo, ms) {
    return new Promise((ok) => {
      const t = setTimeout(() => { this.ouvintes = this.ouvintes.filter((o) => o !== f); ok(false); }, ms);
      const f = (m) => { if (m.method === metodo) { clearTimeout(t); this.ouvintes = this.ouvintes.filter((o) => o !== f); ok(true); } };
      this.ouvintes.push(f);
    });
  }
  async avaliar(expressao) {
    const r = await this.enviar('Runtime.evaluate', { expression: expressao, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('erro ao avaliar na página');
    return r.result.value;
  }
}

async function abrirNavegador(exe, perfil) {
  const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let falhou = null;
  proc.on('error', (e) => { falhou = e; });
  const arq = path.join(perfil, 'DevToolsActivePort');
  let porta = null;
  for (let i = 0; i < 100 && !porta; i++) {
    if (falhou) throw new Error(`o navegador não abriu: ${falhou.message}`);
    try { porta = Number(fs.readFileSync(arq, 'utf8').split('\n')[0]) || null; } catch { /* ainda não gravou */ }
    if (!porta) await dormir(150);
  }
  if (!porta) throw new Error('o navegador não abriu a porta de controle em 15 s');
  let alvo = null;
  for (let i = 0; i < 40 && !alvo; i++) {
    try { alvo = (await (await fetch(`http://127.0.0.1:${porta}/json`)).json()).find((t) => t.type === 'page'); } catch { /* tenta de novo */ }
    if (!alvo) await dormir(150);
  }
  if (!alvo) throw new Error('o navegador não abriu nenhuma página');
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((ok, falha) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', () => falha(new Error('não conectou ao navegador')), { once: true }); });
  return { proc, cdp: new Cdp(ws), ws };
}

async function navegar(cdp, url, espera) {
  const carregou = cdp.esperarEvento('Page.loadEventFired', 30_000);
  await cdp.enviar('Page.navigate', { url });
  if (!(await carregou)) throw new Error('a página não terminou de carregar em 30 s');
  await dormir(espera);
}

async function entrar(cdp, { login, email, senha }) {
  await navegar(cdp, login, 500);
  const foco = (seletores) => `(() => { for (const s of ${JSON.stringify(seletores)}) { const el = document.querySelector(s); if (el) { el.focus(); el.select?.(); return true; } } return false; })()`;
  if (!(await cdp.avaliar(foco(['input[type=email]', 'input[name=email]', 'input[type=text]'])))) throw new Error('não achei o campo de e-mail no login');
  await cdp.enviar('Input.insertText', { text: email });
  if (!(await cdp.avaliar(foco(['input[type=password]'])))) throw new Error('não achei o campo de senha no login');
  await cdp.enviar('Input.insertText', { text: senha });
  const antes = await cdp.avaliar('location.href');
  const clicou = await cdp.avaliar("(() => { const b = document.querySelector('button[type=submit]'); if (b) { b.click(); return true; } return false; })()");
  if (!clicou) {
    for (const tipo of ['keyDown', 'keyUp']) await cdp.enviar('Input.dispatchKeyEvent', { type: tipo, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: tipo === 'keyDown' ? '\r' : undefined });
  }
  for (let i = 0; i < 60; i++) {
    await dormir(250);
    try {
      if ((await cdp.avaliar('location.href')) !== antes && (await cdp.avaliar('document.readyState')) === 'complete') return;
    } catch { /* navegando */ }
  }
}

function semSegredo(u) {
  const p = new URL(u);
  p.username = '';
  p.password = '';
  p.search = '';
  p.hash = '';
  return p.toString();
}

export async function conferir({ url, login = null, email = null, senhaEnv = null, cookies = [], saida = null, espera = 1500, navegador = null, rolagem = 0, env = process.env }) {
  const exe = acharNavegador(navegador);
  if (!exe) throw new Error('não achei o Edge nem o Chrome (use --navegador <exe>)');
  const pasta = saida ?? path.join(os.tmpdir(), 'conferir-390', new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15));
  fs.mkdirSync(pasta, { recursive: true });
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'conferir-390-perfil-'));
  let aberto = null;
  try {
    aberto = await abrirNavegador(exe, perfil);
    const { cdp } = aberto;
    await cdp.enviar('Page.enable');
    await cdp.enviar('Network.enable');
    for (const c of cookies) await cdp.enviar('Network.setCookie', { name: c.nome, value: c.valor, url });
    if (login) {
      const senha = env[senhaEnv];
      if (!senha) throw new Error(`a variável de ambiente ${senhaEnv} está vazia ou não existe`);
      await entrar(cdp, { login, email, senha });
    }
    const rodadas = [];
    for (const r of RODADAS) {
      for (const tema of TEMAS) {
        await cdp.enviar('Emulation.setDeviceMetricsOverride', { width: r.largura, height: r.altura, deviceScaleFactor: r.fator, mobile: r.mobile });
        await cdp.enviar('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: tema === 'claro' ? 'light' : 'dark' }] });
        await navegar(cdp, url, espera);
        const medicao = await cdp.avaliar(`(${medirNaPagina.toString()})(${r.largura})`);
        const png = (await cdp.enviar('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })).data;
        const arquivo = path.join(pasta, `${r.largura}-${tema}.png`);
        fs.writeFileSync(arquivo, Buffer.from(png, 'base64'));
        const rodada = { largura: r.largura, tema, medicao, achados: achados(medicao, { largura: r.largura }), print: arquivo };
        if (rolagem) {
          // sem barra de rolagem: no celular ela some com atraso, entra no print e faz a cena travada parecer viva
          await cdp.enviar('Emulation.setScrollbarsHidden', { hidden: true });
          const paradas = [];
          for (let i = 0; i <= rolagem; i++) {
            const pct = Math.round((i / rolagem) * 100);
            await cdp.avaliar(`(${rolarNaPagina.toString()})(${i / rolagem})`);
            await dormir(Math.max(400, Math.min(espera, 900)));
            const p = await cdp.avaliar(`(${medirParadaNaPagina.toString()})(${r.largura})`);
            const shot = Buffer.from((await cdp.enviar('Page.captureScreenshot', { format: 'png' })).data, 'base64');
            const arqParada = path.join(pasta, `${r.largura}-${tema}-rolagem-${String(pct).padStart(3, '0')}.png`);
            fs.writeFileSync(arqParada, shot);
            paradas.push({ pct, ...p, hash: crypto.createHash('sha1').update(shot).digest('hex'), print: arqParada });
          }
          await cdp.enviar('Emulation.setScrollbarsHidden', { hidden: false });
          rodada.paradas = paradas;
          rodada.achados.push(...achadosRolagem(paradas));
        }
        rodadas.push(rodada);
      }
    }
    const relatorio = { url: semSegredo(url), data: new Date().toISOString(), rodadas };
    fs.writeFileSync(path.join(pasta, 'relatorio.json'), JSON.stringify(relatorio, null, 2));
    return { relatorio, saida: pasta, totalAchados: rodadas.reduce((n, r) => n + r.achados.length, 0) };
  } finally {
    try { aberto?.ws.close(); } catch { /* já fechado */ }
    try { aberto?.proc.kill(); } catch { /* já saiu */ }
    await dormir(500);
    try { fs.rmSync(perfil, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* o sistema ainda segura um arquivo */ }
  }
}

async function main() {
  let args;
  try { args = lerArgumentos(process.argv.slice(2)); } catch (e) { console.error(`${e.message}\n\n${USO}`); process.exit(2); }
  if (args.ajuda) { console.log(USO); return; }
  let r;
  try { r = await conferir(args); } catch (e) { console.error(`erro: ${e.message}`); process.exit(2); }
  for (const x of r.relatorio.rodadas) {
    console.log(`${x.largura} ${x.tema}: ${x.achados.length} achados`);
    for (const a of x.achados.slice(0, 8)) console.log(`  [${a.tipo}] ${a.onde} — ${a.detalhe}`);
  }
  console.log(`Prints e relatório: ${r.saida}`);
  process.exit(r.totalAchados ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
