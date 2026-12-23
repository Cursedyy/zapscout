import { describe, expect, it } from "vitest";
import { agregarNotasOmiePorCanal, agregarVendasPorCanal, CANAIS_POR_API, CANAIS_VIA_OMIE, ehCanalVendedorOmie, juntarLinhasCanal } from "./mimo-vendas-canal";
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

  it("pedido com a tabela Distribuidor Regional tem linha própria e sai de Tele vendas", () => {
    const r = agregarVendasPorCanal([
      { id: "1", leadId: "l1", cliente: "A", total: 1000, createdAt: "2026-12-02T15:00:00Z", status: "confirmado" },
      { id: "2", leadId: "l1", cliente: "A", total: 500000, createdAt: "2026-12-03T15:00:00Z", status: "confirmado", tabela: "distribuidor_regional" },
    ], "2026-12-01", "2026-12-31");
    expect(r.meses).toEqual([
      { mes: "2026-12", canal: "distribuidor_regional", pedidos: 1, valor: 500000 },
      { mes: "2026-12", canal: "tele_vendas", pedidos: 1, valor: 1000 },
    ]);
  });

  it("os demais canais ficam para integração via API", () => {
    expect(CANAIS_POR_API.map(([c]) => c)).toEqual(["venda_direta", "venda_indireta", "ecommerce", "mercado_livre", "tiktok", "amazon"]);
  });
});

describe("vendas por canal: NFs do Omie pelo vendedor", () => {
  const nota = (id: number, data: string, vendedorId: number | null, liquidoCentavos: number, clienteId = id, pessoaFisica = false) =>
    ({ id, data, clienteId, cliente: `Cliente ${clienteId}`, liquidoCentavos, vendedorId, pessoaFisica });
  const mapa = new Map([[10, "venda_direta"], [20, "venda_indireta"], [30, "tele_vendas"], [40, "ignorar"]] as const);

  it("soma a NF no canal do vendedor, por mês da NF; CPF sem vendedor tem linha própria; CNPJ sem vendedor/sem canal vai para Sem canal", () => {
    const r = agregarNotasOmiePorCanal([
      nota(1, "2026-11-30", 10, 100_00, 1),
      nota(2, "2026-12-01", 10, 50_00, 1),
      nota(3, "2026-12-02", 20, 300_00),
      nota(4, "2026-12-02", 20, 200_00),
      nota(5, "2026-12-03", 30, 999_00),
      nota(6, "2026-12-03", 40, 777_00),
      nota(7, "2026-12-03", null, 60_00),
      nota(8, "2026-12-04", 50, 40_00),
      nota(9, "2026-12-04", null, 59_90, 9, true),
      nota(10, "2026-12-04", 10, 70_00, 10, true),
    ], mapa, [{ codigo: 10, nome: "Elisandro" }, { codigo: 20, nome: "Luciano" }, { codigo: 60, nome: "Sem NF" }]);
    expect(r.meses).toEqual([
      { mes: "2026-11", canal: "venda_direta", pedidos: 1, valor: 100_00 },
      { mes: "2026-12", canal: "venda_direta", pedidos: 2, valor: 120_00 },
      { mes: "2026-12", canal: "venda_indireta", pedidos: 2, valor: 500_00 },
      { mes: "2026-12", canal: "pf_omie", pedidos: 1, valor: 59_90 },
      { mes: "2026-12", canal: "sem_canal", pedidos: 2, valor: 100_00 },
    ]);
    expect(r.fora).toEqual({
      teleVendas: { nfs: 1, valor: 999_00 },
      ecommercePessoaFisica: { nfs: 1, valor: 59_90 },
      ignoradas: { nfs: 1, valor: 777_00 },
      semVendedor: { nfs: 1, valor: 60_00 },
      vendedorSemCanal: { nfs: 1, valor: 40_00 },
    });
    expect(r.clientes.map(([k]) => k)).toEqual([
      "2026-11|venda_direta|omie:1", "2026-12|venda_direta|omie:1", "2026-12|venda_indireta|omie:3",
      "2026-12|venda_indireta|omie:4", "2026-12|sem_canal|omie:7", "2026-12|sem_canal|omie:8", "2026-12|pf_omie|omie:9", "2026-12|venda_direta|omie:10",
    ]);
    expect(r.vendedores.map((v) => [v.codigo, v.nome, v.canal, v.nfs])).toEqual([
      [30, "Vendedor 30", "tele_vendas", 1],
      [40, "Vendedor 40", "ignorar", 1],
      [20, "Luciano", "venda_indireta", 2],
      [10, "Elisandro", "venda_direta", 3],
      [50, "Vendedor 50", null, 1],
      [60, "Sem NF", null, 0],
    ]);
  });

  it("junta painel e Omie em ordem de mês e de canal da tela", () => {
    expect(juntarLinhasCanal(
      [{ mes: "2026-12", canal: "tele_vendas", pedidos: 1, valor: 1 }],
      [{ mes: "2026-12", canal: "sem_canal", pedidos: 1, valor: 1 }, { mes: "2026-12", canal: "venda_direta", pedidos: 1, valor: 1 }, { mes: "2026-11", canal: "venda_indireta", pedidos: 1, valor: 1 }],
    ).map((l) => `${l.mes} ${l.canal}`)).toEqual(["2026-11 venda_indireta", "2026-12 venda_direta", "2026-12 tele_vendas", "2026-12 sem_canal"]);
  });

  it("só venda direta e indireta vêm do Omie", () => {
    expect(CANAIS_VIA_OMIE).toEqual(["venda_direta", "venda_indireta"]);
    expect(ehCanalVendedorOmie("tele_vendas")).toBe(true);
    expect(ehCanalVendedorOmie("ecommerce")).toBe(false);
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
