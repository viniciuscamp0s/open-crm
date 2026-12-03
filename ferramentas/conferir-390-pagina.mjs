// Medidas feitas dentro da página e decisões puras da conferência de tela (usado por ferramentas/conferir-390.mjs).

const LIMITE_POR_TIPO = 15;

// Roda dentro da página (serializada por toString): devolve só medidas brutas, sem decisão.
// larg = a largura emulada: no modo celular o navegador alarga o innerWidth até o conteúdo que estoura, então ele não serve de régua.
export function medirNaPagina(larg) {
  const cs = (el) => getComputedStyle(el);
  const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const sel = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${CSS.escape(el.id)}`;
    else {
      const c = [...el.classList].slice(0, 2);
      if (c.length) s += `.${c.map((x) => CSS.escape(x)).join('.')}`;
    }
    if (el.parentElement) s += `:nth-child(${[...el.parentElement.children].indexOf(el) + 1})`;
    return s.slice(0, 80);
  };
  const visivel = (el) => {
    const r = el.getBoundingClientRect();
    const c = cs(el);
    return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none' && c.opacity !== '0';
  };
  const textoProprio = (el) => norm([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '));
  const emRolagem = (el) => {
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const o = cs(p).overflowX;
      if (o === 'auto' || o === 'scroll') return true;
    }
    return false;
  };
  const todos = [...document.body.querySelectorAll('*')].filter((el) => !['SCRIPT', 'STYLE', 'NOSCRIPT', 'HEAD'].includes(el.tagName));
  const cortados = [];
  const vazando = [];
  for (const el of todos) {
    const t = textoProprio(el);
    if (!t || !visivel(el)) continue;
    const c = cs(el);
    if (c.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 2 && c.textOverflow !== 'ellipsis' && !emRolagem(el)) {
      cortados.push({ seletor: sel(el), texto: t.slice(0, 60), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflowX: c.overflowX });
    }
    const direita = el.getBoundingClientRect().right;
    if (direita > larg + 1 && !emRolagem(el)) vazando.push({ seletor: sel(el), texto: t.slice(0, 60), direita: Math.round(direita) });
  }
  const alvos = [];
  for (const el of document.querySelectorAll('a[href], button, input, select, textarea, [role=button], [onclick], summary')) {
    if (el.tagName === 'INPUT' && el.type === 'hidden') continue;
    if (!visivel(el)) continue;
    if (el.tagName === 'A' && cs(el).display === 'inline' && el.parentElement
      && [...el.parentElement.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const r = el.getBoundingClientRect();
    alvos.push({ seletor: sel(el), texto: norm(el.textContent || el.value || el.getAttribute('aria-label')).slice(0, 60), largura: Math.round(r.width), altura: Math.round(r.height) });
  }
  const numeros = [];
  const re = /R\$\s*\d[\d.,]*|\d[\d.,]*\s?(?:%|kWh|kW|kWp|mil|m²|km|h)?/g;
  const andador = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = andador.nextNode(); n; n = andador.nextNode()) {
    const pai = n.parentElement;
    if (!pai || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(pai.tagName) || !visivel(pai)) continue;
    for (const m of n.textContent.matchAll(re)) {
      const trecho = m[0].trim();
      if (trecho.length < 3) continue;
      const rg = document.createRange();
      rg.setStart(n, m.index);
      rg.setEnd(n, m.index + m[0].length);
      const tops = [...rg.getClientRects()].filter((r) => r.width > 0).map((r) => r.top);
      if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 4) numeros.push({ seletor: sel(pai), trecho: trecho.slice(0, 40), linhas: new Set(tops.map((t) => Math.round(t / 4))).size });
    }
  }
  return {
    innerWidth: larg, docScrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth,
    cortados, vazando, alvos, numeros,
  };
}

// Decisão pura sobre a medição bruta (é a que o teste cobre).
export function achados(medicao, { largura }) {
  const lista = [];
  const limitar = (tipo, itens, detalhe, onde) => {
    for (const it of itens.slice(0, LIMITE_POR_TIPO)) lista.push({ tipo, gravidade: 'erro', detalhe: detalhe(it), onde: onde(it), total: itens.length });
  };
  const maior = Math.max(medicao.docScrollWidth ?? 0, medicao.bodyScrollWidth ?? 0);
  if (maior > medicao.innerWidth + 1) {
    lista.push({ tipo: 'rolagem-horizontal', gravidade: 'erro', detalhe: `a página tem ${maior} px de largura e a janela ${medicao.innerWidth} px`, onde: 'documento', total: 1 });
  }
  const cortes = [
    ...(medicao.cortados ?? []).map((c) => ({ onde: c.seletor, detalhe: `texto cortado (${c.scrollWidth} px em ${c.clientWidth} px): ${c.texto}` })),
    ...(medicao.vazando ?? []).map((v) => ({ onde: v.seletor, detalhe: `texto passa da borda direita (${v.direita} px): ${v.texto}` })),
  ];
  limitar('texto-cortado', cortes, (c) => c.detalhe, (c) => c.onde);
  if (largura <= 600) {
    const pequenos = (medicao.alvos ?? []).filter((a) => a.largura < 44 || a.altura < 44);
    limitar('alvo-pequeno', pequenos, (a) => `alvo de ${a.largura}x${a.altura} px (mínimo 44): ${a.texto}`, (a) => a.seletor);
  }
  limitar('numero-partido', medicao.numeros ?? [], (n) => `número em ${n.linhas} linhas: ${n.trecho}`, (n) => n.seletor);
  return lista;
}

// Decisão pura sobre as paradas de rolagem (cada uma: pct, scrollY, docScrollWidth, innerWidth, hash do print, fontesComErro).
export function achadosRolagem(paradas) {
  const lista = [];
  const travadas = [];
  for (let i = 1; i < paradas.length; i++) {
    const a = paradas[i - 1];
    const b = paradas[i];
    if (Math.abs(b.scrollY - a.scrollY) > 1 && b.hash === a.hash) travadas.push(`${a.pct}% a ${b.pct}%`);
  }
  if (travadas.length) lista.push({ tipo: 'cena-travada', gravidade: 'erro', detalhe: `a rolagem andou e a tela ficou idêntica (cena fixada que não anima, camada que não sai ou trecho vazio): ${travadas.join(', ')}`, onde: 'rolagem', total: travadas.length });
  const largas = paradas.filter((p) => p.docScrollWidth > p.innerWidth + 1);
  if (largas.length && largas.some((p) => p.pct > 0)) {
    lista.push({ tipo: 'rolagem-horizontal-no-meio', gravidade: 'erro', detalhe: `página mais larga que a janela em ${largas.map((p) => `${p.pct}% (${p.docScrollWidth} px)`).join(', ')}`, onde: 'rolagem', total: largas.length });
  }
  const fontes = [...new Set(paradas.flatMap((p) => p.fontesComErro ?? []))];
  if (fontes.length) lista.push({ tipo: 'fonte-falhou', gravidade: 'erro', detalhe: `fonte que não carregou: ${fontes.slice(0, LIMITE_POR_TIPO).join(', ')}`, onde: 'document.fonts', total: fontes.length });
  if (paradas.length > 1 && paradas.every((p) => Math.abs(p.scrollY - paradas[0].scrollY) <= 1)) {
    lista.push({ tipo: 'rolagem-nao-andou', gravidade: 'erro', detalhe: 'a página não rolou em nenhuma parada (altura igual à janela, ou a rolagem é controlada por outro elemento)', onde: 'rolagem', total: 1 });
  }
  return lista;
}

// Roda na página: rola até a fração k (com Lenis, quando a página usa) e devolve a posição real.
export function rolarNaPagina(k) {
  document.documentElement.style.scrollBehavior = 'auto';
  const max = Math.max(0, document.documentElement.scrollHeight - innerHeight);
  const alvo = Math.round(max * k);
  if (window.lenis?.scrollTo) window.lenis.scrollTo(alvo, { immediate: true, force: true });
  else window.scrollTo(0, alvo);
  return true;
}
export function medirParadaNaPagina(larg) {
  return {
    scrollY: Math.round(scrollY), innerWidth: larg,
    docScrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    fontesComErro: document.fonts ? [...document.fonts].filter((f) => f.status === 'error').map((f) => f.family.replace(/["']/g, '')) : [],
  };
}
