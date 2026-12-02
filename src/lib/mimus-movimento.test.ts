import { describe, expect, it } from "vitest";
import {
  encaixarMimusNaBorda,
  limitesMimus,
  limitarPontoMimus,
  pontoInterageComConteudoCentral,
  pontoInterageComRetangulo,
  pontoEstaNoPerimetro,
  posicoesPasseioMimus,
} from "./mimus-movimento";

describe("movimento do mascote Mimus", () => {
  it("reserva sidebar, cabeçalho, feedback e safe areas", () => {
    expect(limitesMimus(1440, 900)).toEqual({ esquerda: 280, direita: 1384, topo: -16, base: 844 });
    expect(limitesMimus(390, 844)).toEqual({ esquerda: -16, direita: 334, topo: -16, base: 788 });
  });

  it("mantém todo o passeio automático no perímetro", () => {
    const limites = limitesMimus(1440, 900);
    const posicoes = posicoesPasseioMimus(limites);
    expect(posicoes).toHaveLength(3);
    expect(posicoes.every((ponto) => pontoEstaNoPerimetro(ponto, limites))).toBe(true);
    expect(posicoes.every((ponto) => !pontoInterageComConteudoCentral(ponto, 1440, 900))).toBe(
      true,
    );

    const mobile = posicoesPasseioMimus(limitesMimus(390, 844));
    expect(mobile).toHaveLength(3);
    expect(mobile.every((ponto) => !pontoInterageComConteudoCentral(ponto, 390, 844))).toBe(true);
  });

  it("não cruza a toolbar nem o sino do shell móvel real", () => {
    const posicoes = posicoesPasseioMimus(limitesMimus(390, 844));
    const toolbarReal = { esquerda: 0, direita: 390, topo: 0, base: 76 };
    const sinoReal = { esquerda: 326, direita: 390, topo: 0, base: 76 };

    expect(posicoes.every((ponto) => !pontoInterageComRetangulo(ponto, toolbarReal))).toBe(true);
    expect(posicoes.every((ponto) => !pontoInterageComRetangulo(ponto, sinoReal))).toBe(true);
    expect(posicoes.some((ponto) => ponto.y === -16)).toBe(false);
  });

  it("limita o drag e encaixa na borda segura mais próxima", () => {
    const limites = limitesMimus(390, 844);
    expect(limitarPontoMimus({ x: -100, y: 900 }, limites)).toEqual({ x: -16, y: 788 });
    const encaixado = encaixarMimusNaBorda({ x: 250, y: 300 }, limites);
    expect(encaixado).toEqual({ x: 334, y: 300 });
    expect(pontoEstaNoPerimetro(encaixado, limites)).toBe(true);
  });
});
