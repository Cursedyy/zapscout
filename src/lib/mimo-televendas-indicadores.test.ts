import { expect, it } from "vitest";
import {
  calcularIndicadoresTelevendas,
  consolidarIndicadoresTelevendas,
} from "./mimo-televendas-indicadores";
const registro = () => ({
  competencia: "2031-04-01",
  orcado: { faturamento: "600", clientes: 12, capturados: 60, qualificados: 30, convertidos: 12 },
  realizado: { faturamento: "500", clientes: 10, capturados: 50, qualificados: 10, convertidos: 5 },
});
it("compara valores, recalcula taxas nos totais e separa planejamento de realizado", () => {
  const r = calcularIndicadoresTelevendas(registro());
  expect(r.ticketMedio).toBe("50");
  expect(r.clientes.desvio).toBe("-2");
  expect(r.qualificados.desvio).toBe("-20");
  expect(r.taxasPlanejadas).toEqual({ conversao: "0.2", qualificacao: "0.5", fechamento: "0.4" });
  expect(r.taxasRealizadas).toEqual({ conversao: "0.1", qualificacao: "0.2", fechamento: "0.5" });
});
it("zero e desconhecido são distintos; sem denominador não há taxa ou ticket", () => {
  const r = registro();
  const empty = {
    faturamento: null,
    clientes: null,
    capturados: 0,
    qualificados: 0,
    convertidos: 0,
  };
  const c = calcularIndicadoresTelevendas({ ...r, realizado: empty });
  expect(c.ticketMedio).toBeNull();
  expect(c.clientes.desvio).toBeNull();
  expect(c.capturados.realizado).toBe(0);
  expect(c.taxasRealizadas).toEqual({ conversao: null, qualificacao: null, fechamento: null });
});
it("histórico preserva totais mensais fornecidos sem somar clientes únicos de períodos distintos", () => {
  const r = registro();
  const h = consolidarIndicadoresTelevendas([{ ...r, competencia: "2031-05-01" }, r]);
  expect(h.map((m) => m.competencia)).toEqual(["2031-04-01", "2031-05-01"]);
  expect(h.map((m) => m.clientes.realizado)).toEqual([10, 10]);
  expect(() => consolidarIndicadoresTelevendas([r, r])).toThrow("duplicada");
});
