import { describe, expect, it } from "vitest";
import { conhecimentoPainelMimus, telaMimusPorRota, TELAS_MIMUS } from "./mimus-conhecimento";

describe("conhecimento do Mimus", () => {
  it("resolve a tela atual e subrotas pela rota mais específica", () => {
    expect(telaMimusPorRota("/mimo/mercado").nome).toBe("Inteligência de mercado");
    expect(telaMimusPorRota("/mimo/leads/123").nome).toBe("Leads");
    expect(telaMimusPorRota("/mimo/desconhecida").nome).toBe("Dashboard");
  });

  it("mantém um mapa legível e sugestões para todas as telas", () => {
    expect(new Set(TELAS_MIMUS.map((tela) => tela.rota)).size).toBe(TELAS_MIMUS.length);
    expect(TELAS_MIMUS.every((tela) => tela.sugestoes.length >= 3)).toBe(true);
    expect(conhecimentoPainelMimus()).toContain("Inteligência de mercado (/mimo/mercado)");
  });
});
