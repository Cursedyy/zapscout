import { describe, expect, it } from "vitest";
import {
  calcularDre,
  documentoDreVazio,
  documentoDreSchema,
  ENTRADAS_DRE,
  METAS_PERCENTUAIS_DRE,
  TRIBUTOS_DRE,
  formatarDecimalDre,
  type DocumentoDre,
} from "./mimo-televendas-dre";

// Entirely synthetic; no constants or values taken from the private spreadsheets.
function preenchido(): DocumentoDre {
  const d = documentoDreVazio("2031-02-01");
  for (const lado of [d.orcado, d.realizado]) {
    for (const key of ENTRADAS_DRE) lado.valores[key] = "0";
    lado.valores.receitaBruta = "2000";
    for (const key of METAS_PERCENTUAIS_DRE) lado.metasPercentuais[key] = "0";
    lado.margemAntesDeducoes = "1";
    for (const key of TRIBUTOS_DRE) lado.tributos[key] = { taxa: null, apurado: "0" };
    lado.clientes = 8;
  }
  return d;
}
const linha = (d: DocumentoDre, chave: string) =>
  calcularDre(d).linhas.find((l) => l.chave === chave)!;

describe("DRE canônica mensal", () => {
  it("mês vazio não inventa receita, taxas, despesas, metas ou clientes", () => {
    const d = calcularDre(documentoDreVazio("2031-02-01"));
    expect(
      d.linhas.every((l) => l.orcado === null && l.realizado === null && l.cobertura === null),
    ).toBe(true);
    expect(Object.values(d.origemTributos.realizado).every((v) => v === "pendente")).toBe(true);
  });

  it("encadeia receita líquida, lucro bruto, contribuição, EBITDA ajustado e resultado líquido", () => {
    const d = preenchido();
    Object.assign(d.realizado.valores, {
      descontos: "40",
      devolucoes: "20",
      cmv: "600",
      taxasCartao: "10",
      fretes: "30",
      comissoes: "20",
      bonificacoes: "10",
      inadimplencia: "5",
      outrasVariaveis: "5",
      brindes: "10",
      captacaoLeads: "20",
      salarios: "70",
      consultorias: "10",
      sistemas: "10",
      rateios: "10",
      outrasFixas: "10",
      antecipacao: "10",
      depreciacao: "5",
      receitasFinanceiras: "15",
    });
    d.realizado.tributos.icms = { taxa: null, apurado: "100" };
    d.realizado.tributos.irpj = { taxa: null, apurado: "20" };
    expect(linha(d, "receitaLiquida").realizado).toBe("1840");
    expect(linha(d, "lucroBruto").realizado).toBe("1230");
    expect(linha(d, "contribuicao").realizado).toBe("1160");
    expect(linha(d, "ebitda").realizado).toBe("1010");
    expect(linha(d, "ebit").realizado).toBe("1005");
    expect(linha(d, "resultadoLiquido").realizado).toBe("1000");
    expect(linha(d, "margemLiquida").realizado).toBe("0.5");
    expect(linha(d, "cargaTributaria").realizado).toBe("120");
    expect(linha(d, "taxaTributaria").realizado).toBe("0.06");
  });

  it("apurações tributárias têm prioridade sobre estimativas, inclusive zero explícito", () => {
    const d = preenchido();
    d.realizado.tributos.pis = { taxa: "0.1234", apurado: "0" };
    expect(linha(d, "pis").realizado).toBe("0");
    expect(calcularDre(d).origemTributos.realizado.pis).toBe("apurado");
    d.realizado.tributos.pis.apurado = null;
    expect(linha(d, "pis").realizado).toBe("246.8");
    expect(calcularDre(d).origemTributos.realizado.pis).toBe("estimado");
  });

  it("tributo ausente propaga pendência sem ser convertido em zero", () => {
    const d = preenchido();
    delete d.realizado.tributos.icms;
    expect(linha(d, "receitaBruta").realizado).toBe("2000");
    expect(linha(d, "receitaLiquida").realizado).toBeNull();
    expect(linha(d, "resultadoLiquido").realizado).toBeNull();
    expect(linha(d, "cargaTributaria").realizado).toBeNull();
  });

  it("falta de despesa fixa não invalida lucro bruto, mas impede EBITDA", () => {
    const d = preenchido();
    delete d.realizado.valores.salarios;
    expect(linha(d, "lucroBruto").realizado).toBe("2000");
    expect(linha(d, "ebitda").realizado).toBeNull();
  });

  it("meta de CMV é complemento da margem antes das deduções, não a margem bruta final", () => {
    const d = preenchido();
    d.orcado.margemAntesDeducoes = "0.625";
    d.orcado.metasPercentuais.descontos = "0.075";
    expect(linha(d, "cmv").orcado).toBe("750");
    expect(linha(d, "descontos").orcado).toBe("150");
    expect(linha(d, "margemBruta").orcado).toBe("0.55");
  });

  it("arredonda só para exibição, sem erro binário ou perda de subcentavos no cálculo", () => {
    const d = preenchido();
    d.orcado.valores.receitaBruta = "0.10";
    d.orcado.metasPercentuais.descontos = "0.125";
    expect(linha(d, "descontos").orcado).toBe("0.0125");
    expect(linha(d, "receitaLiquida").orcado).toBe("0.0875");
    expect(formatarDecimalDre("0.0875")).toBe("0,09");
    expect(formatarDecimalDre("-0.015")).toBe("−0,02");
  });

  it("usa faturamento bruto como denominador e desvio de margem em pontos percentuais", () => {
    const d = preenchido();
    d.orcado.margemAntesDeducoes = "0.6";
    d.realizado.valores.cmv = "600";
    const m = linha(d, "margemBruta");
    expect(m.orcado).toBe("0.6");
    expect(m.realizado).toBe("0.7");
    expect(m.desvio).toBe("10");
    expect(linha(d, "cmv").desvioPp).toBe("-10");
  });

  it("base ou meta zero torna razão indefinida, sem apagar o zero informado", () => {
    const d = preenchido();
    d.orcado.valores.receitaBruta = "0";
    d.realizado.valores.receitaBruta = "0";
    expect(linha(d, "receitaBruta").realizado).toBe("0");
    expect(linha(d, "receitaBruta").cobertura).toBeNull();
    expect(linha(d, "margemLiquida").realizado).toBeNull();
    expect(linha(d, "taxaTributaria").realizado).toBeNull();
  });

  it("permite prejuízo calculado e não transforma cobertura negativa em resultado favorável", () => {
    const d = preenchido();
    d.realizado.valores.cmv = "3000";
    expect(linha(d, "resultadoLiquido").realizado).toBe("-1000");
    expect(linha(d, "margemLiquida").realizado).toBe("-0.5");
  });

  it("preserva competência e recusa datas não mensais/valores inválidos", () => {
    for (const competencia of ["2031-02-02", "2031-13-01", "2031-00-01"]) {
      expect(() => documentoDreVazio(competencia)).toThrow();
    }
    for (const value of ["-10", "1.234", "NaN", "1e6", "1,00"]) {
      const d = preenchido();
      d.realizado.valores.receitaBruta = value;
      expect(documentoDreSchema.safeParse(d).success).toBe(false);
    }
    expect(calcularDre(preenchido()).competencia).toBe("2031-02-01");
  });
});
