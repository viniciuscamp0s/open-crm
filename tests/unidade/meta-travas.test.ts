import { describe, expect, it } from "vitest";
import { decidirAbertura, proximaVaga, validarFrases } from "@/lib/meta/abertura";

// Travas da abertura (docs/cadastro-meta.md), uma condição por caso: cada uma sozinha tem de segurar a abertura.

const agora = new Date("2026-12-10T15:00:00Z");
const base = {
  paginaLigada: true,
  abrir: true,
  freioEm: null,
  ligadoDesde: new Date("2026-12-01T00:00:00Z"),
  criadoEm: new Date("2026-12-10T14:59:00Z"),
  agora,
  whatsappConectado: true,
  saiu: false,
  humano: false,
  temMensagem: false,
  modoSdr: "real" as const,
  numerosTeste: [] as string[],
  telefone: "5511999990000",
};

describe("decidirAbertura, uma trava de cada vez", () => {
  it("abre quando nada segura", () => {
    expect(decidirAbertura(base)).toEqual({ abrir: true });
  });
  it.each([
    [{ paginaLigada: false }, "sem_abertura"],
    [{ abrir: false }, "sem_abertura"],
    [{ freioEm: agora }, "freio"],
    [{ whatsappConectado: false }, "sem_abertura"],
    [{ saiu: true }, "ja_em_conversa"],
    [{ humano: true }, "ja_em_conversa"],
    [{ temMensagem: true }, "ja_em_conversa"],
    [{ modoSdr: "teste" as const }, "fora_do_teste"],
    [{ criadoEm: new Date("2026-11-30T23:59:59Z") }, "atrasado"],
    [{ criadoEm: new Date(agora.getTime() - 6 * 60 * 60_000 - 1) }, "atrasado"],
  ])("%o segura com %s", (mudanca, estado) => {
    const r = decidirAbertura({ ...base, ...mudanca });
    expect(r.abrir).toBe(false);
    if (!r.abrir) expect(r.estado).toBe(estado);
  });
  it("modo teste abre para o número de teste", () => {
    expect(decidirAbertura({ ...base, modoSdr: "teste", numerosTeste: ["5511999990000"] })).toEqual({ abrir: true });
  });
  it("cadastro com exatamente 6 h ainda abre", () => {
    expect(decidirAbertura({ ...base, criadoEm: new Date(agora.getTime() - 6 * 60 * 60_000) })).toEqual({ abrir: true });
  });
});

describe("proximaVaga: 10 por hora, 60 por dia", () => {
  const minutosAtras = (m: number) => new Date(agora.getTime() - m * 60_000);
  const vinte = () => 20_000;
  it("9 na última hora: a 10ª sai agora", () => {
    const tentativas = Array.from({ length: 9 }, (_, i) => minutosAtras(50 - i * 5));
    expect(proximaVaga({ tentativas, naoAntesDe: agora, agora, intervaloMs: vinte })).toBeNull();
  });
  it("10 na última hora: a 11ª espera a mais antiga completar 1 h", () => {
    const tentativas = Array.from({ length: 10 }, (_, i) => minutosAtras(55 - i * 5));
    expect(proximaVaga({ tentativas, naoAntesDe: agora, agora, intervaloMs: vinte })).toEqual(minutosAtras(55 - 60));
  });
  it("59 no dia: a 60ª sai agora; 60 no dia: espera", () => {
    const dia = (n: number) => Array.from({ length: n }, (_, i) => minutosAtras(1430 - i * 20));
    expect(proximaVaga({ tentativas: dia(59), naoAntesDe: agora, agora, intervaloMs: vinte })).toBeNull();
    expect(proximaVaga({ tentativas: dia(60), naoAntesDe: agora, agora, intervaloMs: vinte })).toEqual(minutosAtras(1430 - 1440));
  });
  it("respeita 20 s depois da última", () => {
    const vaga = proximaVaga({ tentativas: [new Date(agora.getTime() - 5_000)], naoAntesDe: agora, agora, intervaloMs: vinte });
    expect(vaga).toEqual(new Date(agora.getTime() + 15_000));
  });
});

describe("validarFrases", () => {
  it.each([
    [[], false],
    [["a", "b", "c", "d"], false],
    [[""], false],
    [["x".repeat(601)], false],
    [["x".repeat(600)], true],
    [["Oi {nome}"], false],
    [["Oi {primeiro_nome} {primeiro_nome}"], false],
    [["Oi {primeiro_nome}, aqui é {atendente}, da {empresa}."], true],
    ["Oi", false],
  ])("%o → %s", (frases, esperado) => {
    expect(validarFrases(frases)).toBe(esperado);
  });
});
