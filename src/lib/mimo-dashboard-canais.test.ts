import { describe, expect, it } from "vitest";
import {
  CANAIS_DASHBOARD,
  PAGINAS_CANAIS_DASHBOARD,
  mesAnterior,
  resumoDistribuidores,
  periodoDoMes,
  resumoSite,
  variacaoPercentual,
} from "./mimo-dashboard-canais";
import { podeAbrirPagina } from "./mimo-acesso";

describe("dashboard por canal", () => {
  it("lista os canais pedidos pela equipe, com Tele Vendas na página inicial", () => {
    expect(CANAIS_DASHBOARD.map((c) => c.rotulo)).toEqual([
      "Tele Vendas",
      "Distribuidor Regional",
      "Site",
      "Mercado Livre",
      "TikTok",
      "Amazon",
    ]);
    expect(CANAIS_DASHBOARD[0].to).toBe("/mimo");
  });

  it("abre as páginas de canal só para administrador e gestor", () => {
    for (const pagina of PAGINAS_CANAIS_DASHBOARD) {
      expect(podeAbrirPagina("administrador", pagina)).toBe(true);
      expect(podeAbrirPagina("gestor", pagina)).toBe(true);
      for (const papel of ["vendedor", "marketing", "lider_marketing", "administrativo"] as const)
        expect(podeAbrirPagina(papel, pagina)).toBe(false);
    }
  });

  it("Distribuidor Regional: indicadores do mês, novos distribuidores e lista por estado", () => {
    const p = (id: string, leadId: string, uf: string, valor: number, criadoEm: string) => ({ id, leadId, cliente: leadId, uf, valor, criadoEm });
    const r = resumoDistribuidores(
      [
        p("3", "b", "SC", 700_000, "2031-03-05T12:00:00Z"),
        p("1", "a", "PR", 500_000, "2031-03-01T02:00:00Z"), // 28/02 23h em SP
        p("2", "a", "PR", 600_000, "2031-03-02T12:00:00Z"),
      ],
      "2031-03",
    );
    expect(r).toMatchObject({ pedidos: 2, valor: 1_300_000, ticketMedio: 650_000, ativos: 2, novos: 1 });
    expect(r.meses.map((m) => m.mes)).toEqual(["2031-03", "2031-02"]);
    expect(r.distribuidores.map((d) => [d.uf, d.pedidos, d.valor, d.ultimoDia])).toEqual([
      ["PR", 2, 1_100_000, "2031-03-02"],
      ["SC", 1, 700_000, "2031-03-05"],
    ]);
    expect(resumoDistribuidores([], "2031-03")).toMatchObject({ pedidos: 0, ticketMedio: null, novos: 0 });
  });

  it("limita o mês corrente a hoje e fecha os meses passados no último dia", () => {
    expect(periodoDoMes("2031-03", "2031-03-10")).toEqual({ inicio: "2031-03-01", fim: "2031-03-10" });
    expect(periodoDoMes("2031-02", "2031-03-10")).toEqual({ inicio: "2031-02-01", fim: "2031-02-28" });
    expect(mesAnterior("2031-01")).toBe("2030-12");
    expect(() => periodoDoMes("2031-13", "2031-03-10")).toThrow();
  });

  it("soma por dia de São Paulo, sem repetir pedido e mostrando dias sem venda", () => {
    const r = resumoSite(
      [
        { origem: "shopify", id: "a", criadoEm: "2031-03-02T02:30:00Z", valor: 10_000 }, // 01/03 23:30 em SP
        { origem: "shopify", id: "b", criadoEm: "2031-03-02T15:00:00Z", valor: 5_000 },
        { origem: "shopify", id: "b", criadoEm: "2031-03-02T15:00:00Z", valor: 5_000 },
        { origem: "nuvemshop", id: "b", criadoEm: "2031-03-03T12:00:00Z", valor: 2_500 },
        { origem: "shopify", id: "fora", criadoEm: "2031-04-01T12:00:00Z", valor: 99_999 },
      ],
      "2031-03-01",
      "2031-03-03",
    );
    expect(r.dias).toEqual([
      { dia: "2031-03-01", pedidos: 1, valor: 10_000 },
      { dia: "2031-03-02", pedidos: 1, valor: 5_000 },
      { dia: "2031-03-03", pedidos: 1, valor: 2_500 },
    ]);
    expect(r).toMatchObject({ pedidos: 3, valor: 17_500, ticketMedio: 5_833 });
    expect(r.melhorDia?.dia).toBe("2031-03-01");
    expect(r.lojas.map((l) => l.origem)).toEqual(["shopify", "nuvemshop"]);
  });

  it("não inventa ticket médio nem variação sem base", () => {
    const vazio = resumoSite([], "2031-03-01", "2031-03-02");
    expect(vazio).toMatchObject({ pedidos: 0, valor: 0, ticketMedio: null, melhorDia: null });
    expect(vazio.dias).toHaveLength(2);
    expect(variacaoPercentual(100, 0)).toBeNull();
    expect(variacaoPercentual(150, 100)).toBe(50);
    expect(variacaoPercentual(75, 100)).toBe(-25);
  });
});
