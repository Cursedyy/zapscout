import { describe, expect, it } from "vitest";
import { ehFalhaDeVersao, importarModulo, MENSAGEM_VERSAO_NOVA } from "./versao-nova";

describe("versão nova publicada com a aba aberta", () => {
  it("reconhece a falha de arquivo antigo nos navegadores", () => {
    expect(ehFalhaDeVersao(new TypeError("Failed to fetch dynamically imported module: https://zapscout.com.br/assets/jspdf.es.min-kW1P18wa.js"))).toBe(true);
    expect(ehFalhaDeVersao(new TypeError("error loading dynamically imported module"))).toBe(true);
    expect(ehFalhaDeVersao(new TypeError("Importing a module script failed."))).toBe(true);
    expect(ehFalhaDeVersao(new Error("Unable to preload CSS for /assets/x.css"))).toBe(true);
    expect(ehFalhaDeVersao(new Error("Desconto excede o valor do produto."))).toBe(false);
    expect(ehFalhaDeVersao(undefined)).toBe(false);
  });
  it("troca só essa falha pela mensagem de recarregar", async () => {
    await expect(importarModulo(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module: x.js")))).rejects.toThrow(MENSAGEM_VERSAO_NOVA);
    await expect(importarModulo(() => Promise.reject(new Error("outro erro")))).rejects.toThrow("outro erro");
    await expect(importarModulo(() => Promise.resolve(42))).resolves.toBe(42);
  });
});
