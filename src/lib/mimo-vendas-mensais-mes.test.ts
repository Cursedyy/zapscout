import { expect, it } from "vitest";
import { calcularVendasMensais, feriadosNacionais, metaDoRegistro, montarDemonstrativoMes } from "./mimo-vendas-mensais";
import { limitesMes, mesesAnterioresMimo, periodoMesAtualMimo } from "./mimo-periodo";

it("monta dezembro/2026 com semanas de segunda a sexta e o Natal como feriado", () => {
  const d = montarDemonstrativoMes("2026-12-01", 5_000_000);
  expect(d.semanas.map((s) => s.dias.map((x) => x.data.slice(8)).join(" "))).toEqual([
    "01 02 03 04", "07 08 09 10 11", "14 15 16 17 18", "21 22 23 24 25", "28 29 30 31",
  ]);
  expect(d.semanas[3].dias.find((x) => x.data === "2026-12-25")?.feriado).toBe(true);
  const r = calcularVendasMensais({ competencia: "2026-12-01", demonstrativo: d, ajustes: {} });
  expect(r.diasUteis).toBe(22);
  expect(r.total).toMatchObject({ orcado: 5_000_000, realizado: 0 });
});

it("inclui os feriados móveis e o 20 de novembro", () => {
  expect(feriadosNacionais(2027).has("2027-03-26")).toBe(true); // Sexta-feira Santa
  expect(feriadosNacionais(2026).has("2026-04-03")).toBe(true);
  expect(feriadosNacionais(2026).has("2026-11-20")).toBe(true);
});

it("usa a meta ajustada pela gestão quando existir", () => {
  const demonstrativo = montarDemonstrativoMes("2026-11-01", 5_000_000);
  expect(metaDoRegistro({ competencia: "2026-11-01", demonstrativo, ajustes: {} })).toBe(5_000_000);
  expect(metaDoRegistro({ competencia: "2026-11-01", demonstrativo, ajustes: { meta: 6_000_000 } })).toBe(6_000_000);
});

it("vira o período no início do mês pelo horário de São Paulo", () => {
  expect(periodoMesAtualMimo(Date.parse("2026-12-01T02:59:00Z"))).toMatchObject({ inicio: "2026-11-01", fim: "2026-11-30" });
  expect(periodoMesAtualMimo(Date.parse("2026-12-01T03:00:00Z"))).toMatchObject({ inicio: "2026-12-01", fim: "2026-12-01" });
  expect(mesesAnterioresMimo(3, Date.parse("2027-01-15T12:00:00Z"))).toEqual(["2026-12-01", "2026-11-01", "2026-10-01"]);
  expect(limitesMes("2028-02-01")).toEqual({ inicio: "2028-02-01", fim: "2028-02-29" });
});
