import { describe, expect, it } from "vitest";
import { agregarVendasPorCanal } from "./mimo-vendas-canal";
describe("vendas por canal", () => {
  it("agrega mês/canal em centavos e separa clientes", () => {
    const r = agregarVendasPorCanal([
      { id: "1", leadId: "l1", cliente: "A", total: 1000, createdAt: "2026-01-31T23:30:00Z", status: "confirmado", canalVenda: "ecommerce" },
      { id: "2", leadId: "l1", cliente: "A", total: 2500, createdAt: "2026-02-01T05:00:00Z", status: "faturado", canalVenda: "ecommerce" },
      { id: "3", leadId: "l2", cliente: "B", total: 700, createdAt: "2026-02-01T12:00:00Z", status: "confirmado" },
      { id: "4", leadId: "l3", cliente: "C", total: 900, createdAt: "2026-02-01T12:00:00Z", status: "cancelado", canalVenda: "amazon" },
    ], "2026-01-01", "2026-02-28");
    expect(r.meses).toEqual(expect.arrayContaining([{ mes: "2026-01", canal: "ecommerce", pedidos: 1, valor: 1000 }, { mes: "2026-02", canal: "ecommerce", pedidos: 1, valor: 2500 }, { mes: "2026-02", canal: "sem_canal", pedidos: 1, valor: 700 }]));
    expect(r.clientes).toHaveLength(3);
    expect(r.clientes.map(([key]) => key)).toContain("2026-01|ecommerce|l1");
  });
});
