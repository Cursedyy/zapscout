import { describe, expect, it } from "vitest";
import {
  itemDeProduto,
  novoPedido,
  novoPedidoComercial,
  pendenciasPedido,
  trocarTabela,
  type Pedido,
  type Produto,
} from "./mimo-pedido";
import { prepararDocumento } from "./mimo-tira-regras";

// Preços sintéticos: o repositório é público.
const produto = (codigo: string, preco: number, precoDistribuidor?: number): Produto => ({
  codigo,
  nome: `Produto ${codigo}`,
  categoria: "Teste",
  descricao: "",
  unidade: "Unidade",
  tipo: "misturinha",
  pesoG: 300,
  preco,
  ativo: true,
  precoDistribuidor,
});
const catalogo = [produto("A", 1000, 900), produto("B", 2000)];
const minimo = (p: Pedido) => pendenciasPedido(p).some((x) => x.includes("pedido mínimo de"));
const preparar = (p: Pedido, anterior: Pedido | null = null) =>
  prepararDocumento(p, "vendedor", catalogo, [], Array(12).fill(313), anterior);

describe("tabela Distribuidor Regional", () => {
  const normal: Pedido = { ...novoPedido(), itens: [itemDeProduto(catalogo[0]!, 10)] };
  const distribuidor: Pedido = {
    ...normal,
    ...trocarTabela(normal, "distribuidor_regional", catalogo),
  };

  it("troca os preços ao mudar de canal e volta ao normal", () => {
    expect(distribuidor.itens[0]).toMatchObject({
      precoOriginal: 900,
      precoNegociado: 900,
      quantidade: 10,
    });
    expect(trocarTabela(distribuidor, undefined, catalogo).itens[0]).toMatchObject({
      precoOriginal: 1000,
      precoNegociado: 1000,
    });
  });

  it("recusa produto sem preço na tabela e tabela vazia", () => {
    const comB = { ...normal, itens: [itemDeProduto(catalogo[1]!)] };
    expect(() => trocarTabela(comB, "distribuidor_regional", catalogo)).toThrow(
      "Produto B não tem preço",
    );
    expect(() => trocarTabela(normal, "distribuidor_regional", [catalogo[1]!])).toThrow(
      "ainda não tem preços",
    );
    expect(() => preparar({ ...comB, tabela: "distribuidor_regional" })).toThrow();
  });

  it("o servidor usa o preço da tabela do pedido, também quando um pedido salvo troca de canal", () => {
    const forjar = (p: Pedido): Pedido => ({
      ...p,
      itens: p.itens.map((i) => ({ ...i, precoOriginal: 1 })),
    });
    expect(preparar(forjar(distribuidor)).itens[0]!.precoOriginal).toBe(900);
    expect(preparar(forjar(distribuidor), normal).itens[0]!.precoOriginal).toBe(900);
    expect(preparar(forjar(normal), distribuidor).itens[0]!.precoOriginal).toBe(1000);
    // Mesma tabela: o preço já gravado no pedido continua valendo.
    const antigo = {
      ...distribuidor,
      itens: distribuidor.itens.map((i) => ({ ...i, precoOriginal: 850 })),
    };
    expect(preparar(distribuidor, antigo).itens[0]!.precoOriginal).toBe(850);
  });

  it("exige R$ 5.000 em produtos antes do desconto do Pix, só nesta tabela", () => {
    const com = (quantidade: number, extra: Partial<Pedido> = {}): Pedido => ({
      ...novoPedidoComercial(),
      tabela: "distribuidor_regional",
      itens: [
        { ...itemDeProduto(catalogo[0]!, quantidade), precoOriginal: 1000, precoNegociado: 1000 },
      ],
      ...extra,
    });
    expect(minimo(com(499))).toBe(true);
    expect(minimo(com(500))).toBe(false);
    expect(minimo(com(10, { tabela: undefined }))).toBe(false);
    expect(minimo(com(10, { amostra: true }))).toBe(false);
  });
});
