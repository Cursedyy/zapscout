import { describe, expect, it } from "vitest";
import { mimusInterageComRetangulo, topoSeguroMimus } from "./mimus-movimento";

describe("posição fixa do mascote Mimus", () => {
  it("fica abaixo da toolbar real no celular", () => {
    const topo = topoSeguroMimus(390, 844, 218);
    expect(topo).toBe(230);
    expect(
      mimusInterageComRetangulo(topo!, 390, { esquerda: 0, direita: 390, topo: 0, base: 218 }),
    ).toBe(false);
  });

  it("oculta quando teclado ou viewport baixa não deixam espaço após a toolbar", () => {
    const topo = topoSeguroMimus(390, 300, 240);
    expect(topo).toBeNull();
    expect(
      topo === null ||
        !mimusInterageComRetangulo(topo, 390, {
          esquerda: 0,
          direita: 390,
          topo: 0,
          base: 240,
        }),
    ).toBe(true);
  });

  it("usa margem estável no desktop sem depender da toolbar lateral", () => {
    expect(topoSeguroMimus(1440, 900, 900)).toBe(12);
  });
});
