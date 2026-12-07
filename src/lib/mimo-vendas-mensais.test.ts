import { expect, it } from "vitest";
import { calcularVendasMensais, valorEmCentavos } from "./mimo-vendas-mensais";

const dia = (data: string, realizado: number, feriado = false) => ({ data, realizado, feriado, orcado: 999 });
const registro = {
  competencia: "2025-01-01",
  demonstrativo: { total: { orcado: 10001, realizado: 1 }, semanas: [
    { numero: 1, dias: [dia("2025-01-01", 500, true), dia("2025-01-02", 5200), dia("2025-01-03", 1000), dia("2025-01-04", 300)] },
    { numero: 2, dias: [dia("2025-01-06", 20)] },
  ] },
};

it("distribui cada centavo da meta e inclui as vendas de dias sem orçamento", () => {
  const r = calcularVendasMensais(registro);
  expect(r.diasUteis).toBe(3);
  expect(r.semanas.flatMap(s => s.dias.map(d => d.orcado))).toEqual([0, 3334, 3334, 0, 3333]);
  expect(r.semanas[0].dias[0]).toMatchObject({ coberturaBps: null, diferenca: 500 });
  expect(r.semanas[0].total).toEqual({ orcado: 6668, realizado: 7000, coberturaBps: 10498, diferenca: 332 });
  expect(r.total).toEqual({ orcado: 10001, realizado: 7020, coberturaBps: 7019, diferenca: -2981 });
});

it("recalcula todos os períodos com uma nova meta e aceita zerar um lançamento anterior", () => {
  const r = calcularVendasMensais({ ...registro, ajustes: { meta: 6000, "2025-01-02": 0 } });
  expect(r.semanas[0].total).toEqual({ orcado: 4000, realizado: 1800, coberturaBps: 4500, diferenca: -2200 });
  expect(r.total).toEqual({ orcado: 6000, realizado: 1820, coberturaBps: 3033, diferenca: -4180 });
  expect(calcularVendasMensais({ ...registro, ajustes: { meta: 0 } }).total)
    .toEqual({ orcado: 0, realizado: 7020, coberturaBps: null, diferenca: 7020 });
});

it.each([["0", 0], ["0,01", 1], ["1.234,56", 123456], ["1.234", 123400], ["20.25", 2025],
  ["", null], ["-1", null], ["12,345", null], ["1..20", null], ["10000000000", null]])(
  "interpreta %s em centavos", (entrada, valor) => { expect(valorEmCentavos(String(entrada))).toBe(valor); });

it("soma os pedidos ao realizado do dia, por cima do valor manual, a partir de dezembro/2026", () => {
  const dez = {
    competencia: "2026-12-01",
    demonstrativo: { total: { orcado: 3000 }, semanas: [
      { numero: 1, dias: [dia("2026-12-03", 0), dia("2026-12-04", 0)] },
      { numero: 2, dias: [dia("2026-12-07", 0), dia("2026-12-31", 0)] },
    ] },
    ajustes: { "2026-12-03": 1000 },
  };
  const pedidos = { "2026-12-03": 30359, "2026-12-05": 100, "2026-12-06": 50, "2026-12-01": 7, "2026-11-30": 999, "2027-01-01": 999 };
  const r = calcularVendasMensais(dez, pedidos);
  const [qui, sex] = r.semanas[0].dias, [seg] = r.semanas[1].dias;
  // 01/12 não tem linha: vai para o próximo dia da tabela; fim de semana cai na segunda.
  expect(qui).toMatchObject({ manual: 1000, pedidos: 30366, realizado: 31366 });
  expect(sex).toMatchObject({ manual: 0, pedidos: 0, realizado: 0 });
  expect(seg).toMatchObject({ manual: 0, pedidos: 150, realizado: 150 });
  expect(r.total.realizado).toBe(31516);
});

it("não soma pedidos nos meses importados da planilha", () => {
  const nov = { ...registro, competencia: "2026-11-01" };
  expect(calcularVendasMensais(nov, { "2026-11-03": 5000 }).total.realizado).toBe(7020);
});

it("redivide o que falta da meta entre os dias úteis restantes", () => {
  const r = (hoje: string) => calcularVendasMensais({ ...registro, ajustes: { "2025-01-02": 5200 } }, {}, hoje);
  // Até 02/01: 500 (feriado) + 5200. Falta 10001 - 5700 = 4301 para 03 e 06.
  const meio = r("2025-01-03");
  expect(meio.semanas.flatMap(s => s.dias.map(d => d.orcado))).toEqual([0, 3334, 2151, 0, 2150]);
  expect(meio.semanas[0].dias[2]).toMatchObject({ orcadoOriginal: 3334, diferenca: 1000 - 2151 });
  expect(meio.total.orcado).toBe(10001);
  expect(meio.andamento).toEqual({ falta: 2981, excedente: 0, diasRestantes: 2, metaPorDia: 2151, faltaHoje: 1151, projecao: 17100 });
  // Fim de semana: hoje não tem meta própria. Mês encerrado: tudo na meta original.
  expect(r("2025-01-05").andamento).toMatchObject({ diasRestantes: 1, metaPorDia: 3001, faltaHoje: null });
  const fim = r("2025-02-01");
  expect(fim.semanas.flatMap(s => s.dias.map(d => d.orcado))).toEqual([0, 3334, 3334, 0, 3333]);
  expect(fim.andamento).toMatchObject({ falta: 2981, diasRestantes: 0, metaPorDia: null, projecao: null });
});

it("zera o que falta quando a meta já foi batida", () => {
  const r = calcularVendasMensais({ ...registro, ajustes: { meta: 3000 } }, {}, "2025-01-06");
  expect(r.andamento).toMatchObject({ falta: 0, excedente: 4020, metaPorDia: 0, faltaHoje: 0 });
});
