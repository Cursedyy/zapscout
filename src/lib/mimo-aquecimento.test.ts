import { describe, expect, it } from "vitest";
import {
  AQUECIMENTO,
  chaveTelefoneBr,
  escolherPar,
  mesmoTelefoneBr,
  relogioSP,
  somarDias,
  textoAquecimento,
  validarAte,
} from "./mimo-aquecimento";

const fixo = (v: number) => () => v;

describe("telefones", () => {
  it("com e sem o nono dígito são o mesmo número", () => {
    expect(mesmoTelefoneBr("555381003562", "5553981003562")).toBe(true);
    expect(mesmoTelefoneBr("+55 (53) 8100-3562", "555381003562")).toBe(true);
    expect(mesmoTelefoneBr("555381003562", "555381004693")).toBe(false);
    expect(mesmoTelefoneBr("", "")).toBe(false);
    expect(chaveTelefoneBr("5511987654321")).toBe("551187654321");
  });
});

describe("relógio de São Paulo", () => {
  it("data, hora e início do dia", () => {
    const r = relogioSP(new Date("2026-12-11T02:30:00Z"));
    expect(r).toMatchObject({ data: "2026-12-10", hora: 23 });
    expect(r.inicioDia.toISOString()).toBe("2026-12-10T03:00:00.000Z");
    expect(somarDias("2026-12-28", 7)).toBe("2027-01-04");
  });
  it("data final entre hoje e 30 dias", () => {
    expect(validarAte("2026-12-10", "2026-12-11")).toMatch("passou");
    expect(validarAte("2026-12-11", "2026-12-11")).toBe("");
    expect(validarAte(somarDias("2026-12-11", 31), "2026-12-11")).toMatch("30 dias");
  });
});

describe("frases", () => {
  it("resposta nunca repete a mensagem anterior", () => {
    for (let i = 0; i < 50; i++) {
      const anterior = textoAquecimento(2, 10, Math.random);
      expect(textoAquecimento(2, 10, Math.random, anterior)).not.toBe(anterior);
    }
  });
  it("abertura pode começar com saudação da hora", () => {
    expect(textoAquecimento(1, 9, fixo(0.99))).toMatch(/dia/);
    expect(textoAquecimento(1, 15, fixo(0.99))).toMatch(/tarde/);
    expect(textoAquecimento(1, 20, fixo(0.99))).toMatch(/noite/);
  });
});

describe("escolha do par", () => {
  const chips = [
    { id: "a", numero: "555381003562" },
    { id: "b", numero: "555381004693" },
  ];
  const agora = new Date("2026-12-11T15:00:00Z");
  it("nunca escolhe o mesmo chip dos dois lados", () => {
    for (const v of [0, 0.3, 0.6, 0.99]) {
      const p = escolherPar(chips, new Map(), agora, fixo(v));
      expect(p?.de.id).not.toBe(p?.para.id);
    }
  });
  it("respeita o teto do dia e o intervalo entre envios do mesmo chip", () => {
    const uso = new Map([
      ["a", { enviadas: AQUECIMENTO.maxEnviosChipDia, ultima: null }],
      ["b", { enviadas: 1, ultima: new Date(agora.getTime() - 60_000) }],
    ]);
    expect(escolherPar(chips, uso, agora, fixo(0))).toBeNull();
    uso.set("b", { enviadas: 1, ultima: new Date(agora.getTime() - 30 * 60_000) });
    expect(escolherPar(chips, uso, agora, fixo(0))).toMatchObject({
      de: { id: "b" },
      para: { id: "a" },
    });
  });
  it("um chip só não aquece", () => {
    expect(escolherPar(chips.slice(0, 1), new Map(), agora, fixo(0))).toBeNull();
  });
});
