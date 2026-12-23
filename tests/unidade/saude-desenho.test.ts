import { describe, expect, it } from "vitest";
import { desenharFunil, porcentagemDeAvanco } from "../../lib/quadro/saude-desenho";

describe("desenho da saúde do funil", () => {
  it("desenha de uma a doze etapas com larguras proporcionais e centralizadas", () => {
    const uma = desenharFunil([8], 100, 20);
    expect(uma).toEqual([{ pontos: "0,0 100,0 87.5,20 12.5,20", largura: 100 }]);

    const doze = desenharFunil([120, 110, 100, 90, 80, 70, 60, 50, 40, 30, 20, 10], 120, 12);
    expect(doze).toHaveLength(12);
    expect(doze[0]).toEqual({ pontos: "0,0 120,0 115,12 5,12", largura: 120 });
    expect(doze[11]).toEqual({ pontos: "50,0 70,0 67.5,12 52.5,12", largura: 20 });
  });

  it("mostra a passagem para a próxima etapa e não divide por zero", () => {
    expect(porcentagemDeAvanco(10, 6)).toBe("60%");
    expect(porcentagemDeAvanco(0, 0)).toBe("—");
  });
});
