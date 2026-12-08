import { expect, it } from "vitest";
import {
  CAMPOS_METAS_ADS,
  derivarAds,
  montarPerformanceAds,
  periodoAds,
  tomCobertura,
  type CampanhaAds,
} from "./mimo-performance-ads";

const campanha = (identidade: string, valores: Partial<CampanhaAds> = {}): CampanhaAds => ({
  identidade,
  campanha: `Campanha ${identidade}`,
  alcance: 10000,
  impressoes: 20000,
  faturamento: 300000,
  investimento: 100000,
  capturados: 50,
  qualificados: 20,
  convertidos: 5,
  ...valores,
});

it("calcula CPL, CPQL, ROAS, ROI e as taxas de uma campanha", () => {
  expect(derivarAds(campanha("a"))).toMatchObject({
    cpl: 2000, // 100000 ÷ 50
    cpql: 5000, // 100000 ÷ 20
    roas: 3,
    roi: 2, // (300000 − 100000) ÷ 100000
    txCapturado: 0.005, // 50 ÷ 10000
    txQualificado: 0.4,
    txConvertido: 0.1,
  });
  // Faturamento menor que o investimento: ROI negativo, não vazio.
  expect(derivarAds(campanha("a", { faturamento: 50000 })).roi).toBe(-0.5);
});

it("divisão por zero e dado indisponível ficam sem valor, nunca zero", () => {
  const semLeads = derivarAds(campanha("a", { capturados: 0, qualificados: 0, convertidos: 0 }));
  expect(semLeads).toMatchObject({ cpl: null, cpql: null, txQualificado: null, txConvertido: null, txCapturado: 0 });
  const semGasto = derivarAds(campanha("a", { investimento: 0 }));
  expect(semGasto).toMatchObject({ roas: null, roi: null, cpl: 0, cpql: 0 });
  expect(derivarAds(campanha("a", { alcance: 0 })).txCapturado).toBeNull();
  const semPedidos = derivarAds(campanha("a", { faturamento: null, convertidos: null }));
  expect(semPedidos).toMatchObject({ roas: null, roi: null, txConvertido: null, cpl: 2000 });
  expect(derivarAds(campanha("a", { investimento: null }))).toMatchObject({ cpl: null, cpql: null, roas: null, roi: null });
});

it("o TOTAL recalcula as razões dos totais em vez de somá-las", () => {
  const b = campanha("b", {
    alcance: 30000, impressoes: 40000, faturamento: 100000, investimento: 300000,
    capturados: 30, qualificados: 5, convertidos: 1,
  });
  const { total, campanhas } = montarPerformanceAds([campanha("a"), b], {});
  expect(total).toMatchObject({
    alcance: 40000, impressoes: 60000, faturamento: 400000, investimento: 400000,
    capturados: 80, qualificados: 25, convertidos: 6,
    cpl: 5000, // 400000 ÷ 80, não 2000 + 10000
    cpql: 16000,
    roas: 1,
    roi: 0,
    txCapturado: 0.002,
    txQualificado: 25 / 80,
    txConvertido: 6 / 80,
  });
  expect(campanhas.map((c) => [c.campanha, c.cpl])).toEqual([["Campanha a", 2000], ["Campanha b", 10000]]);
});

it("coluna com campanha sem dado fica sem total; sem campanhas, tudo fica sem valor", () => {
  const r = montarPerformanceAds([campanha("a"), campanha("b", { capturados: null, alcance: null })], {});
  expect(r.total).toMatchObject({ capturados: null, alcance: null, cpl: null, txCapturado: null, investimento: 200000, roas: 3 });
  expect(r.incompletas).toBe(1);
  const vazio = montarPerformanceAds([], { ads_investimento: 500000 });
  expect(Object.values(vazio.total).every((v) => v === null)).toBe(true);
  expect(Object.values(vazio.cobertura).every((v) => v === null)).toBe(true);
  expect(vazio.meta.investimento).toBe(500000);
  expect(vazio.incompletas).toBe(0);
});

it("as metas das colunas derivadas saem das metas base", () => {
  const { meta } = montarPerformanceAds([], {
    ads_alcance: 100000, ads_impressoes: 250000, ads_faturamento: 2000000, ads_investimento: 500000,
    ads_capturados: 200, ads_qualificados: 80, ads_convertidos: 20,
    tv_capturados_dia: 999, // metas de outro painel não entram
  });
  expect(meta).toEqual({
    alcance: 100000, impressoes: 250000, faturamento: 2000000, investimento: 500000,
    capturados: 200, qualificados: 80, convertidos: 20,
    cpl: 2500, cpql: 6250, roas: 4, roi: 3, txCapturado: 0.002, txQualificado: 0.4, txConvertido: 0.1,
  });
  expect(CAMPOS_METAS_ADS.map((c) => c.chave)).toEqual([
    "ads_alcance", "ads_impressoes", "ads_faturamento", "ads_investimento",
    "ads_capturados", "ads_qualificados", "ads_convertidos",
  ]);
  // Meta parcial: só as razões com as duas metas base têm valor.
  expect(montarPerformanceAds([], { ads_investimento: 500000, ads_capturados: 200 }).meta).toMatchObject({
    cpl: 2500, cpql: null, roas: null, roi: null, txCapturado: null,
  });
});

it("cobertura = realizado ÷ meta; sem meta ou com meta zero fica sem valor", () => {
  const { cobertura } = montarPerformanceAds([campanha("a")], {
    ads_faturamento: 600000, ads_investimento: 200000, ads_capturados: 40, ads_qualificados: 0,
  });
  expect(cobertura).toMatchObject({
    faturamento: 0.5,
    investimento: 0.5,
    capturados: 1.25,
    qualificados: null, // meta zero
    alcance: null, // sem meta
    cpl: 0.4, // 2000 ÷ (200000 ÷ 40)
    roas: 1, // 3 ÷ 3
    roi: 1,
    cpql: null,
  });
});

it("cobertura não é colorida em investimento, CPL e CPQL; volume só fica ruim com o mês fechado", () => {
  expect(tomCobertura("faturamento", 1, false)).toBe("bom");
  expect(tomCobertura("faturamento", 0.4, false)).toBeNull();
  expect(tomCobertura("faturamento", 0.4, true)).toBe("ruim");
  expect(tomCobertura("roas", 0.4, false)).toBe("ruim");
  expect(tomCobertura("txQualificado", 1.2, false)).toBe("bom");
  for (const coluna of ["investimento", "cpl", "cpql"] as const) {
    expect(tomCobertura(coluna, 0.4, true)).toBeNull();
    expect(tomCobertura(coluna, 1.4, true)).toBeNull();
  }
  expect(tomCobertura("roas", null, true)).toBeNull();
});

it("período: dia 1 até ontem no mês atual, mês inteiro nos fechados, nada sem dia fechado", () => {
  expect(periodoAds("2026-12-01", "2026-12-08")).toEqual({ inicio: "2026-12-01", fim: "2026-12-07", fechado: false });
  expect(periodoAds("2026-12-01", "2026-12-02")).toEqual({ inicio: "2026-12-01", fim: "2026-12-01", fechado: false });
  expect(periodoAds("2026-12-01", "2026-12-31")).toEqual({ inicio: "2026-12-01", fim: "2026-12-30", fechado: false });
  // Dia 1: ainda não existe D-1 dentro do mês.
  expect(periodoAds("2026-12-01", "2026-12-01")).toBeNull();
  expect(periodoAds("2027-01-01", "2026-12-08")).toBeNull();
  expect(periodoAds("2026-11-01", "2026-12-08")).toEqual({ inicio: "2026-11-01", fim: "2026-11-30", fechado: true });
  expect(periodoAds("2026-12-01", "2027-01-01")).toEqual({ inicio: "2026-12-01", fim: "2026-12-31", fechado: true });
  expect(periodoAds("2028-02-01", "2028-03-01")).toEqual({ inicio: "2028-02-01", fim: "2028-02-29", fechado: true });
});
