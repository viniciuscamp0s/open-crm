import { describe, expect, it } from "vitest";
import { dentroDaJanela, proximoHorarioPermitido } from "@/lib/follow-up/janela";
import { JANELA_DO_PRAZO, PERGUNTA_DO_PRAZO, perguntouPrazo } from "@/lib/sdr/prazo";

const br = (iso: string) => new Date(`${iso}-03:00`);
const FUSO = "America/Sao_Paulo";

describe("pergunta do prazo", () => {
  it("reconhece a pergunta e paráfrases; outras perguntas com 'quando' não contam", () => {
    expect(perguntouPrazo(PERGUNTA_DO_PRAZO)).toBe(true);
    expect(perguntouPrazo("Legal. E quando você quer contratar?")).toBe(true);
    expect(perguntouPrazo("Quando posso ligar?")).toBe(false);
    expect(perguntouPrazo("Quando você quer receber a visita?")).toBe(false);
    expect(perguntouPrazo("Quando quiser. Você quer começar pelo básico?")).toBe(false);
  });

  it("silêncio só encaminha de segunda a sábado, das 08h às 20h", () => {
    expect(dentroDaJanela(br("2026-11-21T19:59:00"), FUSO, JANELA_DO_PRAZO)).toBe(true);
    expect(dentroDaJanela(br("2026-11-21T20:00:00"), FUSO, JANELA_DO_PRAZO)).toBe(false);
    expect(dentroDaJanela(br("2026-11-22T10:00:00"), FUSO, JANELA_DO_PRAZO)).toBe(false);
    expect(proximoHorarioPermitido(br("2026-11-21T21:00:00"), FUSO, JANELA_DO_PRAZO)).toEqual(br("2026-11-23T08:00:00"));
    // A janela do follow-up não mudou.
    expect(dentroDaJanela(br("2026-11-21T19:00:00"), FUSO)).toBe(false);
  });
});
