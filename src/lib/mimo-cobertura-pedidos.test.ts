import { describe, expect, it } from "vitest";
import { coberturaPedidos, type PedidoCobertura } from "./mimo-cobertura-pedidos";

const pedido = (p: Partial<PedidoCobertura>): PedidoCobertura => ({
  id: crypto.randomUUID(),
  numero: 1,
  criadoEm: "2026-12-01T12:00:00Z",
  status: "confirmado",
  total: 0,
  cliente: "Cliente A",
  itens: [],
  ...p,
});

describe("cobertura de pedidos", () => {
  it("capturado = confirmado+faturado+enviado+entregue; atendido = faturado+enviado+entregue", () => {
    const r = coberturaPedidos([
      pedido({ status: "confirmado", total: 20_000 }),
      pedido({ status: "faturado", total: 30_000 }),
      pedido({ status: "enviado", total: 25_000 }),
      pedido({ status: "entregue", total: 25_000 }),
      pedido({ status: "aguardando_pagamento", total: 99_000 }),
      pedido({ status: "rascunho", total: 99_000 }),
      pedido({ status: "cancelado", total: 99_000 }),
    ]);
    expect(r.capturado).toBe(100_000);
    expect(r.atendido).toBe(80_000);
    expect(r.pendencia).toBe(20_000);
    expect(r.cobertura).toBe(0.8);
    expect(r.qtd).toEqual({ capturados: 4, atendidos: 3, pendentes: 1 });
  });

  it("sem pedidos capturados a cobertura fica vazia, não zero", () => {
    expect(coberturaPedidos([pedido({ status: "rascunho", total: 1 })]).cobertura).toBeNull();
  });

  it("agrupa pendências por cliente (mais antigo primeiro) e por produto", () => {
    const r = coberturaPedidos([
      pedido({
        numero: 12,
        cliente: "Loja São João",
        criadoEm: "2026-12-02T10:00:00Z",
        total: 5_000,
        itens: [{ codigo: "UN01", nome: "Papinha", quantidade: 6, valor: 4_000 }],
      }),
      pedido({
        numero: 9,
        cliente: "loja sao joao ",
        criadoEm: "2026-12-01T10:00:00Z",
        total: 3_000,
        itens: [{ codigo: "UN01", nome: "Papinha", quantidade: 4, valor: 3_000 }],
      }),
      pedido({
        numero: 10,
        cliente: "Mercado B",
        criadoEm: "2026-12-01T15:00:00Z",
        total: 9_000,
        itens: [
          { codigo: "UN01", nome: "Papinha", quantidade: 2, valor: 1_000 },
          { codigo: "DP02", nome: "Display", quantidade: 1, valor: 8_000 },
        ],
      }),
      pedido({ status: "faturado", cliente: "Mercado B", total: 7_000, itens: [] }),
    ]);
    expect(r.porCliente.map((c) => [c.cliente, c.pedidos.map((p) => p.numero), c.valor])).toEqual([
      ["Loja São João", [9, 12], 8_000],
      ["Mercado B", [10], 9_000],
    ]);
    expect(r.porProduto).toEqual([
      { codigo: "UN01", nome: "Papinha", quantidade: 12, valor: 8_000, clientes: 2 },
      { codigo: "DP02", nome: "Display", quantidade: 1, valor: 8_000, clientes: 1 },
    ]);
  });
});
