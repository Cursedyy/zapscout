import { describe, expect, it } from "vitest";
import {
  encaixarMimusNaBorda,
  limitesMimus,
  limitarPontoMimus,
  pontoEstaNoPerimetro,
  posicoesPasseioMimus,
} from "./mimus-movimento";

describe("movimento do mascote Mimus", () => {
  it("reserva sidebar, cabeçalho, feedback e safe areas", () => {
    expect(limitesMimus(1440, 900)).toEqual({ esquerda: 280, direita: 1348, topo: 16, base: 712 });
    expect(limitesMimus(390, 844)).toEqual({ esquerda: 12, direita: 306, topo: 76, base: 624 });
  });

  it("mantém todo o passeio automático no perímetro", () => {
    const limites = limitesMimus(1440, 900);
    const posicoes = posicoesPasseioMimus(limites);
    expect(posicoes).toHaveLength(8);
    expect(posicoes.every((ponto) => pontoEstaNoPerimetro(ponto, limites))).toBe(true);
  });

  it("limita o drag e encaixa na borda segura mais próxima", () => {
    const limites = limitesMimus(390, 844);
    expect(limitarPontoMimus({ x: -100, y: 900 }, limites)).toEqual({ x: 12, y: 624 });
    const encaixado = encaixarMimusNaBorda({ x: 250, y: 300 }, limites);
    expect(encaixado).toEqual({ x: 306, y: 300 });
    expect(pontoEstaNoPerimetro(encaixado, limites)).toBe(true);
  });
});
