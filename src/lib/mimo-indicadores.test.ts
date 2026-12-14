import { describe, expect, it } from "vitest";
import { diasDaCompetencia, levarDiasParaLinhas, levarParaLinhas, montarIndicadores, type DiaIndicadores } from "./mimo-indicadores";
import { lerCampoMeta, resolverMetasDoMes, textoCampoMeta } from "./mimo-metas-indicadores";

const semana = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const dia = (data: string, extra: Partial<DiaIndicadores> = {}): DiaIndicadores => ({
  data, util: semana(data) !== 0 && semana(data) !== 6, faturamentoOrcado: 0, faturamentoRealizado: 0,
  investimento: 0, clientes: 0, capturados: 0, qualificados: 0, convertidos: 0, ...extra,
});
const METAS = { tv_investimento_dia: 10000, tv_clientes_dia: 3, tv_capturados_dia: 80, tv_qualificados_dia: 20, tv_convertidos_dia: 4 };

describe("indicadores de Tele Vendas", () => {
  it("monta dezembro/2026 com semanas de domingo a sábado e totais do mês", () => {
    const dias = diasDaCompetencia("2026-12-01").map((d) =>
      dia(d, d === "2026-12-04" ? { faturamentoOrcado: 500000, faturamentoRealizado: 200000, clientes: 2, capturados: 100, qualificados: 10, convertidos: 5, investimento: 20000 } : {}));
    const t = montarIndicadores(dias, METAS);
    expect(t.semanas.map((s) => [s.dias[0].data, s.dias.length])).toEqual([
      ["2026-12-01", 5], ["2026-12-06", 7], ["2026-12-13", 7], ["2026-12-20", 7], ["2026-12-27", 5],
    ]);
    const sexta = t.semanas[0].dias[3];
    expect(sexta.faturamento).toEqual({ orcado: 500000, realizado: 200000, cobertura: 0.4, delta: -300000 });
    expect(sexta.ticket).toBe(100000);
    expect(sexta.capturados).toEqual({ orcado: 80, realizado: 100, cobertura: 1.25, delta: 20 });
    expect([sexta.txConversao, sexta.txQualificacao, sexta.txFechamento]).toEqual([0.05, 0.1, 0.5]);
    // Clientes só têm meta em dia útil; investimento e leads, todos os dias.
    expect(t.semanas[0].dias[4].clientes.orcado).toBe(0);
    expect(t.semanas[0].total.clientes.orcado).toBe(12);
    expect(t.semanas[0].total.investimento.orcado).toBe(50000);
    expect(t.total.investimento).toEqual({ orcado: 310000, realizado: 20000, cobertura: 20000 / 310000, delta: -290000 });
    expect(t.total.capturados.orcado).toBe(80 * 31);
    expect(t.total.clientes.orcado).toBe(3 * 23);
  });

  it("sem metas o orçado fica vazio e sem Vendas diárias o faturamento não tem orçado", () => {
    const t = montarIndicadores([dia("2026-12-01", { capturados: 3, faturamentoRealizado: 100 })], {}, false);
    expect(t.total.capturados).toEqual({ orcado: null, realizado: 3, cobertura: null, delta: null });
    expect(t.total.faturamento.orcado).toBeNull();
    expect(t.total.ticket).toBeNull();
  });

  it("fim de semana solto no começo do mês entra na primeira semana com dia útil", () => {
    const t = montarIndicadores(diasDaCompetencia("2027-05-01").map((d) => dia(d)), {});
    expect(t.semanas[0].dias.map((d) => d.data).slice(0, 3)).toEqual(["2027-05-01", "2027-05-02", "2027-05-03"]);
    expect(t.semanas[0].dias).toHaveLength(8);
  });

  it("leva a contagem do fim de semana para a próxima linha", () => {
    const linhas = ["2026-12-04", "2026-12-07"];
    expect([...levarParaLinhas(linhas, { "2026-12-05": 2, "2026-12-07": 1, "2026-12-30": 1, "2027-01-02": 9 }, "2026-12-")])
      .toEqual([["2026-12-07", 4]]);
  });

  it("leva investimento e leads do fim de semana para a próxima linha, sem perder o total", () => {
    const dias = [dia("2026-12-04", { capturados: 1 }), dia("2026-12-05", { capturados: 2, investimento: 50 }), dia("2026-12-07", { capturados: 3, convertidos: 1 }), dia("2026-12-12", { qualificados: 4 })];
    expect([...levarDiasParaLinhas(["2026-12-07", "2026-12-04"], dias)]).toEqual([
      ["2026-12-04", { investimento: 0, capturados: 1, qualificados: 0, convertidos: 0 }],
      ["2026-12-07", { investimento: 50, capturados: 5, qualificados: 4, convertidos: 1 }],
    ]);
  });
});

describe("metas dos indicadores", () => {
  it("usa as metas do mês ou herda do mês anterior sem os lançamentos com data", () => {
    expect(resolverMetasDoMes("2026-12-01", null)).toEqual({ metas: {}, versao: 0, herdadaDe: null });
    expect(resolverMetasDoMes("2026-12-01", { competencia: "2026-12-01", versao: 3, metas: { tv_clientes_dia: 3 } }))
      .toEqual({ metas: { tv_clientes_dia: 3 }, versao: 3, herdadaDe: null });
    expect(resolverMetasDoMes("2027-01-01", { competencia: "2026-12-01", versao: 3, metas: { tv_clientes_dia: 3, "site_visitas:2026-12-05": 9 } }))
      .toEqual({ metas: { tv_clientes_dia: 3 }, versao: 0, herdadaDe: "2026-12-01" });
    expect(resolverMetasDoMes("2026-12-01", { competencia: "2026-12-01", versao: 1, metas: { "X!": "a" } }).metas).toEqual({});
  });

  it("lê e escreve os campos do diálogo", () => {
    expect(lerCampoMeta("1.500,5", "moeda")).toBe(150050);
    expect(lerCampoMeta("100", "moeda")).toBe(10000);
    expect(lerCampoMeta(" ", "moeda")).toBeNull();
    expect(lerCampoMeta("1,234", "moeda")).toBeUndefined();
    expect(lerCampoMeta("2.480", "inteiro")).toBe(2480);
    expect(lerCampoMeta("3,5", "inteiro")).toBeUndefined();
    expect(textoCampoMeta(150050, "moeda")).toBe("1.500,50");
    expect(textoCampoMeta(undefined, "inteiro")).toBe("");
  });
});
