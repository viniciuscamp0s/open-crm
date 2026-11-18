import { beforeEach, describe, expect, it } from "vitest";
import { dentroDoLimite, zerarLimitesParaTestes } from "@/server/http/limite";

beforeEach(() => zerarLimitesParaTestes());

describe("limite por minuto em memória", () => {
  it("conta por chave e reabre depois de 1 minuto", () => {
    for (let i = 0; i < 3; i++) expect(dentroDoLimite("a", 3, 1000 + i)).toBe(true);
    expect(dentroDoLimite("a", 3, 1010)).toBe(false);
    expect(dentroDoLimite("b", 3, 1010)).toBe(true);
    expect(dentroDoLimite("a", 3, 61_001)).toBe(true);
  });

  it("enxurrada de chaves novas não trava chave nova", () => {
    for (let i = 0; i < 10_050; i++) dentroDoLimite(`lixo:${i}`, 5, 5000);
    expect(dentroDoLimite("legitima", 5, 5001)).toBe(true);
    expect(dentroDoLimite("legitima", 5, 5002)).toBe(true);
  });
});
