// Anti-SSRF do webhook de saída (docs/api.md): o CRM nunca faz requisição para a própria rede (banco,
// Evolution, painel da nuvem em 169.254.169.254) só porque alguém cadastrou esse endereço. Regra pura: o
// servidor resolve o nome e passa cada IP aqui, na hora de conectar (server/webhooks/rede.ts).

function ipv4ParaNumeros(ip: string): number[] | null {
  const partes = ip.split(".");
  if (partes.length !== 4) return null;
  const n = partes.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : Number.NaN));
  return n.every((x) => x >= 0 && x <= 255) ? n : null;
}

function ipv4Proibido(n: number[]): boolean {
  const [a = 0, b = 0, c = 0] = n;
  return (
    a === 0 || // 0.0.0.0/8 ("esta rede")
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // 100.64/10 (CGNAT)
    (a === 169 && b === 254) || // link-local e metadados da nuvem
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) || // testes de rede
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224 // multicast, reservado e broadcast
  );
}

/** Expande um IPv6 para 8 grupos de 16 bits (aceita o IPv4 embutido no fim). */
function ipv6ParaGrupos(ip: string): number[] | null {
  let s = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0] ?? "";
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4?.[1]) {
    const n = ipv4ParaNumeros(v4[1]);
    if (!n) return null;
    s = `${s.slice(0, -v4[1].length)}${((n[0] ?? 0) * 256 + (n[1] ?? 0)).toString(16)}:${((n[2] ?? 0) * 256 + (n[3] ?? 0)).toString(16)}`;
  }
  const metades = s.split("::");
  if (metades.length > 2) return null;
  const parte = (x: string) => (x ? x.split(":") : []);
  const esq = parte(metades[0] ?? "");
  const dir = parte(metades[1] ?? "");
  const faltam = 8 - esq.length - dir.length;
  if ((metades.length === 1 && faltam !== 0) || faltam < 0) return null;
  const grupos = [...esq, ...Array(metades.length === 2 ? faltam : 0).fill("0"), ...dir];
  if (grupos.length !== 8 || !grupos.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return grupos.map((g) => Number.parseInt(g, 16));
}

/** true quando o IP é da rede interna, local ou reservado. IP que não se entende também é proibido. */
export function ipProibido(ip: string): boolean {
  const v4 = ipv4ParaNumeros(ip);
  if (v4) return ipv4Proibido(v4);
  const g = ipv6ParaGrupos(ip);
  if (!g) return true;
  const [g0 = 0, , , , , g5 = 0, g6 = 0, g7 = 0] = g;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g7 === 1) return true; // ::1
  // IPv4 dentro do IPv6 (::ffff:a.b.c.d e ::a.b.c.d): vale a regra do IPv4.
  if (g.slice(0, 5).every((x) => x === 0) && (g5 === 0xffff || g5 === 0)) {
    return ipv4Proibido([g6 >> 8, g6 & 255, g7 >> 8, g7 & 255]);
  }
  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 (rede privada)
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
  if ((g0 & 0xff00) === 0xff00) return true; // multicast
  if (g0 === 0x2001 && g[1] === 0x0db8) return true; // documentação
  if (g0 === 0x0064 && g[1] === 0xff9b) return true; // NAT64 (pode apontar para IPv4 interno)
  return false;
}

export function ehIpLiteral(host: string): boolean {
  return ipv4ParaNumeros(host) !== null || host.includes(":");
}

export type ConferenciaUrl = { ok: true; url: URL } | { ok: false; motivo: string };

/**
 * Confere o endereço cadastrado. Só https, sem usuário e senha na URL, sem nome local; IP escrito direto
 * passa pela mesma regra do IP resolvido. `redeInterna` (OPEN_CRM_WEBHOOK_REDE_INTERNA=1) libera http e
 * endereço interno, para quem roda o n8n na mesma máquina ou rede.
 */
export function conferirUrlDeWebhook(bruta: string, redeInterna: boolean): ConferenciaUrl {
  let url: URL;
  try {
    url = new URL(bruta.trim());
  } catch {
    return { ok: false, motivo: "url_invalida" };
  }
  if (url.protocol !== "https:" && !(redeInterna && url.protocol === "http:"))
    return { ok: false, motivo: redeInterna ? "use_http_ou_https" : "use_https" };
  if (url.username || url.password) return { ok: false, motivo: "credencial_na_url" };
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) return { ok: false, motivo: "url_invalida" };
  if (!redeInterna) {
    if (host === "localhost" || /\.(localhost|local|internal|lan|home|intranet)$/.test(host) || !host.includes("."))
      if (!ehIpLiteral(host)) return { ok: false, motivo: "endereco_interno" };
    if (ehIpLiteral(host) && ipProibido(host)) return { ok: false, motivo: "endereco_interno" };
  }
  return { ok: true, url };
}
