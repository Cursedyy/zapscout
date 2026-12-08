import { describe, expect, it } from "vitest";
import { montarAcompanhamentoSite, orcadoPorDia } from "./mimo-dashboard-site";
import { chaveMetaSchema, comMetasHerdadas } from "./mimo-metas-indicadores";

// Valores sintéticos: nenhum número real da loja entra no repositório.
const soma = (v: number[]) => v.reduce((s, n) => s + n, 0);

describe("acompanhamento diário do site", () => {
  it("divide a meta do mês pelos dias sem perder centavos", () => {
    for (const [meta, dias] of [[100_000, 31], [10, 3], [1, 30], [999_999_999, 28], [0, 31]]) {
      const partes = orcadoPorDia(meta, dias);
      expect(partes).toHaveLength(dias);
      expect(soma(partes)).toBe(meta);
      expect(Math.max(...partes) - Math.min(...partes)).toBeLessThanOrEqual(1);
    }
    const t = montarAcompanhamentoSite("2031-03", [], { site_faturamento_mes: 100_000 });
    expect(t.total.orcado).toBe(100_000);
    expect(soma(t.semanas.map((s) => s.total.orcado ?? 0))).toBe(100_000);
  });

  it("mostra todos os dias do mês em semanas de domingo a sábado", () => {
    // Março/2031 começa num sábado; junho/2031, num domingo.
    const marco = montarAcompanhamentoSite("2031-03", [], {});
    expect(marco.semanas.map((s) => [s.numero, s.dias[0].data, s.dias.length])).toEqual([
      [1, "2031-03-01", 8], // o sábado solto entra na primeira semana com dia útil
      [2, "2031-03-09", 7],
      [3, "2031-03-16", 7],
      [4, "2031-03-23", 7],
      [5, "2031-03-30", 2],
    ]);
    const junho = montarAcompanhamentoSite("2031-06", [], {});
    expect(junho.semanas.map((s) => s.dias.length)).toEqual([7, 7, 7, 7, 2]);
    expect(montarAcompanhamentoSite("2032-02", [], {}).semanas.flatMap((s) => s.dias)).toHaveLength(29);
  });

  it("calcula as fórmulas da planilha no dia", () => {
    const t = montarAcompanhamentoSite(
      "2031-06",
      [{ dia: "2031-06-02", pedidos: 4, valor: 80_000 }],
      {
        site_faturamento_mes: 3_000_000,
        "site_investimento:2031-06-02": 20_000,
        "site_cliques:2031-06-02": 500,
        "site_visitas:2031-06-02": 400,
        "site_carrinho:2031-06-02": 40,
        "site_checkouts:2031-06-02": 16,
      },
    );
    expect(t.semanas[0].dias[1]).toEqual({
      data: "2031-06-02",
      orcado: 100_000,
      realizado: 80_000,
      cobertura: 0.8,
      delta: -20_000,
      investimento: 20_000,
      cliques: 500,
      visitas: 400,
      carrinho: 40,
      checkouts: 16,
      pedidos: 4,
      txConversao: 0.01,
      txCheckout: 0.25,
      txCarrinho: 0.1,
      cpa: 5_000,
      ticket: 20_000,
      roi: 3,
      roas: 4,
    });
  });

  it("divisão por zero vira vazio, nunca zero nem infinito", () => {
    const t = montarAcompanhamentoSite(
      "2031-06",
      [{ dia: "2031-06-01", pedidos: 0, valor: 0 }, { dia: "2031-06-02", pedidos: 2, valor: 10_000 }],
      {
        site_faturamento_mes: 0,
        "site_investimento:2031-06-01": 5_000,
        "site_visitas:2031-06-01": 100,
        "site_investimento:2031-06-02": 0,
        "site_visitas:2031-06-02": 0,
        "site_carrinho:2031-06-02": 0,
        "site_checkouts:2031-06-02": 0,
      },
    );
    const [semPedido, semBase] = t.semanas[0].dias;
    // Dia com investimento e sem pedido: sem CPA nem ticket; ROI e ROAS existem (−100% e zero).
    expect(semPedido).toMatchObject({ cpa: null, ticket: null, txConversao: 0, roi: -1, roas: 0, cobertura: null, delta: 0 });
    expect(semBase).toMatchObject({ txConversao: null, txCheckout: null, txCarrinho: null, roi: null, roas: null, cpa: 0 });
  });

  it("dia sem lançamento fica vazio e os totais somam só o que foi lançado", () => {
    const vendas = [
      { dia: "2031-06-01", pedidos: 1, valor: 10_000 },
      { dia: "2031-06-02", pedidos: 3, valor: 50_000 },
    ];
    const semNada = montarAcompanhamentoSite("2031-06", vendas, {});
    expect(semNada.semanas[0].dias[0]).toMatchObject({
      orcado: null, cobertura: null, delta: null, investimento: null, cliques: null, visitas: null,
      carrinho: null, checkouts: null, txConversao: null, txCheckout: null, txCarrinho: null, cpa: null,
      roi: null, roas: null, realizado: 10_000, pedidos: 1, ticket: 10_000,
    });
    expect(semNada.total).toMatchObject({ realizado: 60_000, pedidos: 4, ticket: 15_000, investimento: null, visitas: null, roas: null });

    const t = montarAcompanhamentoSite("2031-06", vendas, {
      "site_investimento:2031-06-02": 10_000,
      "site_visitas:2031-06-02": 300,
    });
    expect(t.semanas[0].total).toMatchObject({ investimento: 10_000, visitas: 300, cliques: null, realizado: 60_000, pedidos: 4 });
    // As razões do total usam só o dia lançado: 50.000 ÷ 10.000 e 3 ÷ 300, sem o dia 1 inflar a conta.
    expect(t.semanas[0].total).toMatchObject({ roas: 5, roi: 4, txConversao: 0.01, txCarrinho: null });
    expect(t.semanas[0].total.cpa).toBeCloseTo(10_000 / 3);
    expect(t.total.roas).toBe(5);
  });

  it("recalcula as razões dos totais em vez de somar ou tirar média das diárias", () => {
    const t = montarAcompanhamentoSite(
      "2031-06",
      [
        { dia: "2031-06-01", pedidos: 1, valor: 10_000 },
        { dia: "2031-06-02", pedidos: 9, valor: 30_000 },
        { dia: "2031-06-08", pedidos: 2, valor: 20_000 },
      ],
      {
        site_faturamento_mes: 300_000,
        "site_investimento:2031-06-01": 10_000, "site_visitas:2031-06-01": 100, "site_carrinho:2031-06-01": 50, "site_checkouts:2031-06-01": 2,
        "site_investimento:2031-06-02": 10_000, "site_visitas:2031-06-02": 300, "site_carrinho:2031-06-02": 30, "site_checkouts:2031-06-02": 18,
        "site_investimento:2031-06-08": 5_000, "site_visitas:2031-06-08": 100, "site_carrinho:2031-06-08": 10, "site_checkouts:2031-06-08": 5,
      },
    );
    const [d1, d2] = t.semanas[0].dias;
    expect([d1.roas, d2.roas]).toEqual([1, 3]);
    expect(t.semanas[0].total).toMatchObject({
      orcado: 70_000, realizado: 40_000, delta: -30_000, investimento: 20_000, visitas: 400, carrinho: 80, checkouts: 20, pedidos: 10,
      txConversao: 0.025, txCheckout: 0.5, txCarrinho: 0.2, cpa: 2_000, ticket: 4_000, roi: 1, roas: 2,
    });
    expect(t.semanas[0].total.cobertura).toBeCloseTo(4 / 7);
    expect(t.total).toMatchObject({
      orcado: 300_000, realizado: 60_000, cobertura: 0.2, delta: -240_000, investimento: 25_000, visitas: 500, pedidos: 12,
      txConversao: 0.024, cpa: 25_000 / 12, ticket: 5_000, roas: 2.4,
    });
    expect(t.total.roi).toBeCloseTo(1.4);
  });

  it("as chaves dos lançamentos cabem no formato aceito pela tabela de metas", () => {
    for (const chave of ["site_faturamento_mes", "site_investimento:2031-06-02", "site_checkouts:2031-06-30"])
      expect(chaveMetaSchema.safeParse(chave).success).toBe(true);
  });
});

describe("primeira gravação de metas no mês", () => {
  it("leva junto as metas herdadas, para o lançamento de um dia não esconder as dos outros painéis", () => {
    const herdado = { metas: { tv_clientes_dia: 3, site_faturamento_mes: 100_000 }, herdadaDe: "2031-05-01" };
    expect(comMetasHerdadas({ "site_visitas:2031-06-01": 40, site_faturamento_mes: null }, herdado)).toEqual({
      tv_clientes_dia: 3,
      site_faturamento_mes: null,
      "site_visitas:2031-06-01": 40,
    });
    const doMes = { metas: { tv_clientes_dia: 3 }, herdadaDe: null };
    expect(comMetasHerdadas({ "site_visitas:2031-06-01": 40 }, doMes)).toEqual({ "site_visitas:2031-06-01": 40 });
  });
});
