import { expect, it } from "vitest";
import { corrigirAcentosErro } from "./texto-acentos";

it("desfaz UTF-8 lido como Latin-1 (erro do simulador, 09/12/2026)", () => {
  expect(corrigirAcentosErro("Limite de simulaÃ§Ãµes atingido; tente mais tarde")).toBe(
    "Limite de simulações atingido; tente mais tarde",
  );
  expect(corrigirAcentosErro("ConfiguraÃ§Ã£o alterada; recarregue")).toBe(
    "Configuração alterada; recarregue",
  );
});

it("mantém texto correto ou ambíguo", () => {
  for (const t of ["Limite de simulações atingido", "Somente gestão", "São Paulo", "Ã", "texto ÃA"])
    expect(corrigirAcentosErro(t)).toBe(t);
});
