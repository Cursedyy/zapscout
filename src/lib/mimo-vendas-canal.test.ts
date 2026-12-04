import { describe, expect, it } from "vitest";
import { agregarVendasPorCanal, CANAIS_POR_API } from "./mimo-vendas-canal";
import { contaNasVendas, modeloAmostra } from "./mimo-pedido";

describe("vendas por canal", () => {
  it("pedidos do painel contam só como Tele vendas, por mês, em centavos, com clientes separados", () => {
    const r = agregarVendasPorCanal([
      { id: "1", leadId: "l1", cliente: "A", total: 1000, createdAt: "2026-01-31T23:30:00Z", status: "confirmado" },
      { id: "2", leadId: "l1", cliente: "A", total: 2500, createdAt: "2026-02-01T05:00:00Z", status: "faturado" },
      { id: "3", leadId: "l2", cliente: "B", total: 700, createdAt: "2026-02-01T12:00:00Z", status: "confirmado" },
      { id: "4", leadId: "l3", cliente: "C", total: 900, createdAt: "2026-02-01T12:00:00Z", status: "cancelado" },
    ], "2026-01-01", "2026-02-28");
    expect(r.meses).toEqual([
      { mes: "2026-01", canal: "tele_vendas", pedidos: 1, valor: 1000 },
      { mes: "2026-02", canal: "tele_vendas", pedidos: 2, valor: 3200 },
    ]);
    expect(r.clientes.map(([key]) => key)).toEqual(["2026-01|tele_vendas|l1", "2026-02|tele_vendas|l1", "2026-02|tele_vendas|l2"]);
  });

  it("pedido de amostra não soma, venha do documento (booleano) ou do banco (texto)", () => {
    const r = agregarVendasPorCanal([
      { id: "1", leadId: "l1", cliente: "A", total: 1000, createdAt: "2026-12-02T15:00:00Z", status: "confirmado" },
      { id: "2", leadId: "l2", cliente: "B", total: 29713, createdAt: "2026-12-02T16:00:00Z", status: "confirmado", amostra: true },
      { id: "3", leadId: "l3", cliente: "C", total: 28602, createdAt: "2026-12-02T17:00:00Z", status: "faturado", amostra: "true" },
    ], "2026-12-01", "2026-12-31");
    expect(r.meses).toEqual([{ mes: "2026-12", canal: "tele_vendas", pedidos: 1, valor: 1000 }]);
  });

  it("os demais canais ficam para integração via API", () => {
    expect(CANAIS_POR_API.map(([c]) => c)).toEqual(["venda_direta", "venda_indireta", "ecommerce", "mercado_livre", "tiktok", "amazon"]);
  });
});

describe("amostra", () => {
  it("modelo é amostra pela marca da configuração ou, sem ela, pelo nome", () => {
    expect(modeloAmostra({ nome: "Amostra Dist." })).toBe(true);
    expect(modeloAmostra({ nome: "amostras distribuidor" })).toBe(true);
    expect(modeloAmostra({ nome: "PDV Distribuidor" })).toBe(false);
    expect(modeloAmostra({ nome: "Amostra Dist.", amostra: false })).toBe(false);
    expect(modeloAmostra({ nome: "Kit degustação", amostra: true })).toBe(true);
  });
  it("só pedido marcado fica fora das vendas", () => {
    expect(contaNasVendas(undefined)).toBe(true);
    expect(contaNasVendas(null)).toBe(true);
    expect(contaNasVendas(false)).toBe(true);
    expect(contaNasVendas("false")).toBe(true);
    expect(contaNasVendas(true)).toBe(false);
    expect(contaNasVendas("true")).toBe(false);
  });
});
