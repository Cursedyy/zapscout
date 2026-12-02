import { describe, expect, it } from "vitest";
import {
  CATEGORIAS_MERCADO,
  calcularMercado,
  categoriaMercadoDoProduto,
  produtosMercado,
  filtroMercadoSchema,
  type DadosMercado,
  type FiltroMercado,
} from "./mimo-mercado";

const dados: DadosMercado = {
  anoPof: 2018,
  anoPopulacao: 2026,
  kgPerCapita: { "104485": { "35": 0.5, "43": 1 }, "4586": { "35": 0.1, "43": 0.2 } },
  municipios: [
    [3550308, "São Paulo", 10_000],
    [3509502, "Campinas", 2_000],
    [4314902, "Porto Alegre", 4_000],
  ],
};
const base: FiltroMercado = {
  categorias: ["mistura_bolo"],
  nivel: "uf",
  regiao: null,
  uf: null,
  busca: "",
  precoKg: null,
};

describe("calcularMercado", () => {
  it("multiplica consumo per capita da UF pela população e soma por UF", () => {
    const r = calcularMercado(dados, base);
    expect(r.linhas.map((l) => [l.chave, l.toneladas])).toEqual([
      ["SP", 6],
      ["RS", 4],
    ]);
    expect(r.total).toMatchObject({ populacao: 16_000, toneladas: 10, valor: null, linhas: 2 });
  });

  it("soma categorias e separa o total de cada uma", () => {
    const r = calcularMercado(dados, {
      ...base,
      categorias: ["mistura_bolo", "geleias"],
      nivel: "regiao",
    });
    expect(r.linhas.map((l) => [l.nome, l.toneladas])).toEqual([
      ["Sudeste", 7.2],
      ["Sul", 4.8],
    ]);
    expect(r.porCategoria.map((c) => [c.id, c.toneladas])).toEqual([
      ["mistura_bolo", 10],
      ["geleias", 2],
    ]);
  });

  it("filtra por UF e busca sem acento, e calcula R$ quando há preço por kg", () => {
    const r = calcularMercado(dados, {
      ...base,
      nivel: "cidade",
      uf: "SP",
      busca: "sao",
      precoKg: 20,
    });
    expect(r.linhas).toEqual([
      {
        chave: "3550308",
        nome: "São Paulo - SP",
        regiao: "Sudeste",
        populacao: 10_000,
        toneladas: 5,
        valor: 100_000,
      },
    ]);
  });

  it("devolve vazio quando nada corresponde ao filtro", () => {
    const r = calcularMercado(dados, { ...base, regiao: "1" });
    expect(r.linhas).toEqual([]);
    expect(r.total.toneladas).toBe(0);
  });
});

describe("filtroMercadoSchema", () => {
  it("recusa categoria desconhecida, UF inválida e lista vazia", () => {
    expect(filtroMercadoSchema.safeParse({ ...base, categorias: [] }).success).toBe(false);
    expect(filtroMercadoSchema.safeParse({ ...base, categorias: ["cerveja"] }).success).toBe(false);
    expect(filtroMercadoSchema.safeParse({ ...base, uf: "XX" }).success).toBe(false);
    expect(filtroMercadoSchema.safeParse(base).success).toBe(true);
  });
});

describe("acesso à página de mercado", () => {
  it("libera gestão, vendas e marketing, e bloqueia administrativo", async () => {
    const { podeAbrirPagina } = await import("./mimo-acesso");
    for (const papel of ["administrador", "gestor", "vendedor", "marketing", "lider_marketing"] as const) {
      expect(podeAbrirPagina(papel, "/mimo/mercado")).toBe(true);
    }
    expect(podeAbrirPagina("administrativo", "/mimo/mercado")).toBe(false);
  });
});

describe("produtos do catálogo no mercado", () => {
  it("classifica pela linha e pelo nome, e não chuta o que não reconhece", () => {
    const de = (nome: string, categoria = "") => categoriaMercadoDoProduto({ nome, categoria });
    expect(de("Bolo Cenoura 300 g", "Bolos")).toBe("mistura_bolo");
    expect(de("Panqueca Cacau 300 g", "Panquecas")).toBe("mistura_panqueca");
    expect(de("Barrinha Banana e Cacau", "Barrinhas")).toBe("barrinhas");
    expect(de("Geleia de uva com fibras 390 g")).toBe("geleias");
    expect(de("Sabor ervas", "Temperinhos")).toBe("temperos");
    expect(de("Letrinhas", "Macarrões")).toBe("macarrao");
    expect(de("Palitinho de grão-de-bico", "Snacks")).toBe("snacks");
    expect(de("Baunilha", "Meu Primeiro Bolinho")).toBe("mistura_bolo");
    expect(de("Produto inédito", "Linha nova")).toBeNull();
  });
  it("traz só os ativos, com preço de tabela por kg quando há preço e peso", () => {
    expect(
      produtosMercado([
        { codigo: "A", nome: "Geleia de uva", categoria: "Geleias", ativo: true, preco: 3900, pesoG: 390 },
        { codigo: "B", nome: "Sem dados", categoria: "Snacks", ativo: true, preco: null, pesoG: null },
        { codigo: "C", nome: "Bolo", categoria: "Bolos", ativo: false, preco: 900, pesoG: 300 },
      ]),
    ).toEqual([
      { codigo: "A", nome: "Geleia de uva", linha: "Geleias", categoria: "geleias", precoKg: 100 },
      { codigo: "B", nome: "Sem dados", linha: "Snacks", categoria: "snacks", precoKg: null },
    ]);
  });
  it("toda categoria tem consumo do IBGE para as 27 UFs nos dados publicados", async () => {
    const { default: publicados } = await import("./mimo-mercado-dados.json");
    for (const c of CATEGORIAS_MERCADO)
      expect(Object.keys((publicados.kgPerCapita as Record<string, object>)[c.codigoPof])).toHaveLength(27);
  });
});
