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

  it("enxurrada de chaves novas não zera o contador de quem já está no limite", () => {
    for (let i = 0; i < 3; i++) dentroDoLimite("atacante", 3, 4000);
    expect(dentroDoLimite("atacante", 3, 4001)).toBe(false);
    for (let i = 0; i < 10_050; i++) dentroDoLimite(`lixo:${i}`, 5, 5000);
    expect(dentroDoLimite("atacante", 3, 5001)).toBe(false);
  });

  it("com o mapa cheio, chave nova conta num balde comum de excesso", () => {
    for (let i = 0; i < 10_001; i++) dentroDoLimite(`lixo:${i}`, 1000, 5000);
    for (let i = 0; i < 2; i++) expect(dentroDoLimite(`nova:${i}`, 2, 5001)).toBe(true);
    expect(dentroDoLimite("nova:3", 2, 5002)).toBe(false);
  });
});
