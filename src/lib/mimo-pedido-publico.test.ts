import { describe, expect, it } from "vitest";
import {
  agruparPorCategoria,
  limparQuantidades,
  PEDIDO_MINIMO_LINK,
  quantidadesDoKit,
  quantidadesParaEnvio,
  resumoPedido,
  type ItemCatalogoLink,
} from "./mimo-pedido-publico";

// Catálogo fictício: nenhum preço real.
const catalogo: ItemCatalogoLink[] = [
  { codigo: "A1", nome: "Produto A", unidade: "Display", preco: 10000, categoria: "Barrinhas" },
  { codigo: "B1", nome: "Produto B", unidade: "Unidade", preco: 2500, categoria: "Bolos" },
  { codigo: "A2", nome: "Produto C", unidade: "Display", preco: 5000, categoria: "Barrinhas" },
  { codigo: "X1", nome: "Produto X", unidade: "", preco: 100, categoria: " " },
];

describe("resumoPedido", () => {
  it("soma subtotais, unidades e quanto falta para o mínimo", () => {
    const r = resumoPedido(catalogo, { A1: 3, B1: 2 });
    expect(r.total).toBe(35000);
    expect(r.unidades).toBe(5);
    expect(r.falta).toBe(PEDIDO_MINIMO_LINK - 35000);
    expect(r.atingiuMinimo).toBe(false);
    expect(r.itens.map((i) => i.codigo)).toEqual(["A1", "B1"]);
  });
  it("atinge o mínimo e limita o progresso a 100%", () => {
    const r = resumoPedido(catalogo, { A1: 20 });
    expect(r.atingiuMinimo).toBe(true);
    expect(r.falta).toBe(0);
    expect(r.progresso).toBe(1);
  });
  it("ignora códigos fora do catálogo e quantidades inválidas", () => {
    const r = resumoPedido(catalogo, { ZZ: 5, A1: -2, B1: 2.7 });
    expect(r.itens).toHaveLength(1);
    expect(r.itens[0]?.quantidade).toBe(2);
  });
});

it("agrupa por categoria mantendo a ordem e usa Outros para vazias", () => {
  expect(
    agruparPorCategoria(catalogo).map((g) => [g.categoria, g.itens.map((i) => i.codigo)]),
  ).toEqual([
    ["Barrinhas", ["A1", "A2"]],
    ["Bolos", ["B1"]],
    ["Outros", ["X1"]],
  ]);
});

it("kit só leva produtos à venda no link", () => {
  expect(
    quantidadesDoKit(
      {
        id: "k",
        nome: "Kit",
        itens: [
          { codigo: "A1", quantidade: 2 },
          { codigo: "FORA", quantidade: 3 },
        ],
      },
      catalogo,
    ),
  ).toEqual({ A1: 2 });
});

it("rascunho salvo é limpo e envio leva só quantidades positivas", () => {
  expect(limparQuantidades({ A1: "4", B1: 0, FORA: 2, A2: "abc" }, catalogo)).toEqual({ A1: 4 });
  expect(limparQuantidades("lixo", catalogo)).toEqual({});
  expect(quantidadesParaEnvio({ A1: 2, B1: 0 })).toEqual({ A1: 2 });
});
