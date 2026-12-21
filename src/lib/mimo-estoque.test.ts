import { describe, expect, it, vi } from "vitest";
import {
  UNIDADES_POR_DISPLAY,
  csvEstoque,
  embalagemOmie,
  montarEstoque,
  rotuloEmbalagem,
  type ReferenciaVendaDireta,
} from "./mimo-estoque";
import {
  consultarEstoqueOmie,
  localEstoqueOmie,
  LOCAL_ESTOQUE_SAO_PAULO,
} from "./mimo-estoque.server";
import { CHAMADAS_PERMITIDAS } from "./mimo-inadimplencia.server";

const TABELA: ReferenciaVendaDireta[] = [
  { codigo: "M001", produto: "BARRA BANANA E CACAU 30G", custo: "1.29", preco: "3.49" },
  { codigo: "M004", produto: "MISTURA CHOCOLATE 300G", custo: "3.91242", preco: "9.39" },
  { codigo: "M015", produto: "MISTURA MILHO 300G", custo: null, preco: "8.4" },
];
const item = (p: Record<string, unknown>) => ({
  nCodProd: 1,
  cCodigo: "",
  cDescricao: "",
  nSaldo: 0,
  nCMC: 0,
  nPendente: 0,
  estoque_minimo: 0,
  reservado: 0,
  fisico: 0,
  codigo_local_estoque: 1,
  ...p,
});

describe("embalagem do item do Omie", () => {
  it("liga unidade, display e caixa ao mesmo produto da Árvore Comercial", () => {
    expect(embalagemOmie("UN001", "BARRA MIMO BANANA E CACAU - UNIDADE")).toEqual({
      referencia: "M001",
      tipo: "unidade",
      unidades: 1,
    });
    expect(embalagemOmie("DP001", "BARRA MIMO BANANA  E CACAU - DISPLAY")).toEqual({
      referencia: "M001",
      tipo: "display",
      unidades: UNIDADES_POR_DISPLAY,
    });
    expect(embalagemOmie("M001", "BARRA NUTRITIVA MIMO BANANA E CACAU - CX C/60 UN")).toEqual({
      referencia: "M001",
      tipo: "caixa",
      unidades: 60,
    });
    expect(embalagemOmie("M004", "MISTURA MÁGICA MIMO CHOCOLATE 300G - CX C/ 12 UN.")).toEqual({
      referencia: "M004",
      tipo: "caixa",
      unidades: 12,
    });
  });
  it("não inventa embalagem nem produto para insumos e códigos fora do padrão", () => {
    expect(embalagemOmie("PRD00007", "FUBÁ DE MILHO 20kg")).toEqual({
      referencia: null,
      tipo: "indefinida",
      unidades: null,
    });
    expect(embalagemOmie("M001", "BARRA BANANA")).toEqual({
      referencia: "M001",
      tipo: "indefinida",
      unidades: null,
    });
  });
});

describe("posição de estoque", () => {
  const registros = [
    item({
      nCodProd: 10,
      cCodigo: "UN001",
      cDescricao: "BARRA BANANA E CACAU - UNIDADE",
      nSaldo: 100,
      nCMC: 1.1,
      estoque_minimo: 200,
    }),
    item({
      nCodProd: 11,
      cCodigo: "DP001",
      cDescricao: "BARRA BANANA E CACAU - DISPLAY",
      nSaldo: 4,
      nCMC: 16.5,
    }),
    item({
      nCodProd: 12,
      cCodigo: "M004",
      cDescricao: "MISTURA CHOCOLATE 300G - CX C/ 12 UN.",
      nSaldo: "2.5",
      nCMC: 40,
      reservado: 1,
    }),
    item({
      nCodProd: 13,
      cCodigo: "UN015",
      cDescricao: "MISTURA MILHO 300G - UNIDADE",
      nSaldo: 10,
      nCMC: 0,
    }),
    item({
      nCodProd: 14,
      cCodigo: "PRD00007",
      cDescricao: "FUBÁ DE MILHO 20kg",
      nSaldo: 3,
      nCMC: 55.555,
    }),
    item({
      nCodProd: 15,
      cCodigo: "UN004",
      cDescricao: "MISTURA CHOCOLATE - UNIDADE",
      nSaldo: -2,
      nCMC: 3,
    }),
    // cExibeTodos="S" também devolve o cadastro sem saldo; ele não entra no contador principal.
    item({
      nCodProd: 16,
      cCodigo: "UN001",
      cDescricao: "BARRA SEM SALDO - UNIDADE",
      nSaldo: 0,
      nCMC: 1.1,
    }),
    // Mesmo produto em outro local de estoque: soma.
    item({
      nCodProd: 14,
      cCodigo: "PRD00007",
      cDescricao: "FUBÁ DE MILHO 20kg",
      nSaldo: 1,
      nCMC: 55.555,
      codigo_local_estoque: 2,
    }),
    { cCodigo: "sem id" },
  ];
  const r = montarEstoque(registros, TABELA);
  const linha = (id: number) => r.linhas.find((l) => l.id === id)!;

  it("calcula valor a custo (Omie e Árvore) e a preço da Venda Direta por embalagem", () => {
    expect(linha(10)).toMatchObject({
      grupo: "venda",
      referencia: "M001",
      unidades: 1,
      saldo: 100,
      abaixoMinimo: true,
      custoOmie: 110,
      valorCustoOmie: 11000,
      custoArvore: 129,
      valorCustoArvore: 12900,
      precoVenda: 349,
      valorVenda: 34900,
    });
    // Display de 15: 15 × 3,49 = 52,35; 4 displays = 209,40.
    expect(linha(11)).toMatchObject({
      unidades: 15,
      precoVenda: 5235,
      valorVenda: 20940,
      custoArvore: 1935,
      valorCustoArvore: 7740,
      valorCustoOmie: 6600,
    });
    // Caixa com 12: 12 × 9,39 = 112,68; 2,5 caixas = 281,70. Custo 12 × 3,91242 = 46,95.
    expect(linha(12)).toMatchObject({
      unidades: 12,
      saldo: 2.5,
      reservado: 1,
      precoVenda: 11268,
      valorVenda: 28170,
      custoArvore: 4695,
      valorCustoOmie: 10000,
    });
  });

  it("deixa em branco o que não tem base, com o motivo", () => {
    expect(linha(13)).toMatchObject({
      custoOmie: null,
      valorCustoOmie: null,
      custoArvore: null,
      valorCustoArvore: null,
      precoVenda: 840,
      valorVenda: 8400,
    });
    expect(linha(13).avisos).toEqual(["Sem custo na Árvore Comercial", "Sem custo médio no Omie"]);
    expect(linha(14)).toMatchObject({
      grupo: "outros",
      referencia: null,
      saldo: 4,
      custoOmie: 5556,
      valorCustoOmie: 22224,
      precoVenda: null,
      valorVenda: null,
    });
    // Saldo negativo aparece, mas não gera valor negativo.
    expect(linha(15)).toMatchObject({ saldo: -2, valorCustoOmie: 0, valorVenda: 0 });
    expect(linha(15).avisos).toContain("Saldo negativo no Omie");
    expect(r.invalidos).toBe(1);
  });

  it("soma os totais e conta o que ficou de fora", () => {
    expect(r.totais).toEqual({
      itens: 6,
      comSaldo: 5,
      abaixoMinimo: 1,
      valorCustoOmie: 11000 + 6600 + 10000 + 22224,
      valorCustoArvore: 12900 + 7740 + Math.round(2.5 * 4695),
      valorVenda: 34900 + 20940 + 28170 + 8400,
      semCustoOmie: 1,
      semCustoArvore: 1,
      semPrecoVenda: 0,
    });
    // Produtos de venda primeiro, em ordem alfabética; insumos por último.
    expect(r.linhas.at(-1)!.id).toBe(14);
  });

  it("exporta CSV com embalagem, valores e observações", () => {
    const csv = csvEstoque(r.linhas);
    expect(csv).toContain("Valor a preço de venda (R$)");
    expect(csv).toMatch(/BARRA BANANA E CACAU - DISPLAY.*Display com 15/);
    expect(csv).toContain("Sem custo na Árvore Comercial; Sem custo médio no Omie");
    expect(rotuloEmbalagem(linha(12))).toBe("Caixa com 12");
    expect(rotuloEmbalagem(linha(14))).toBe("");
  });
});

describe("consulta ao Omie (somente leitura)", () => {
  const cfg = {
    appKey: "x",
    secret: "y",
    empresaId: "00000000-0000-4000-8000-000000000001",
    modo: "simulacao" as const,
  };
  const resposta = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("pagina o ListarPosEstoque incluindo produtos sem movimento na data e não chama mais nada", async () => {
    const esperar = vi.fn(async () => {});
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        resposta({
          nPagina: 1,
          nTotPaginas: 2,
          nTotRegistros: 2,
          produtos: [
            item({
              nCodProd: 10,
              cCodigo: "UN001",
              cDescricao: "BARRA - UNIDADE",
              nSaldo: 5,
              nCMC: 1,
            }),
          ],
        }),
      )
      .mockResolvedValueOnce(
        resposta({
          nPagina: 2,
          nTotPaginas: 2,
          nTotRegistros: 2,
          produtos: [
            item({ nCodProd: 11, cCodigo: "X", cDescricao: "INSUMO", nSaldo: 1, nCMC: 2 }),
          ],
        }),
      );
    const r = await consultarEstoqueOmie(cfg, "2026-12-01", TABELA, { fetcher, esperar });
    expect(r).toMatchObject({
      data: "2026-12-01",
      lidos: 2,
      tabela: 3,
      omie: { situacao: "com_registros", totalRegistros: 2, totalPaginas: 2 },
    });
    expect(r.totais.valorVenda).toBe(5 * 349);
    const corpos = fetcher.mock.calls.map((c) => JSON.parse(c[1].body));
    expect(corpos.map((c) => c.call)).toEqual(["ListarPosEstoque", "ListarPosEstoque"]);
    expect(corpos.map((c) => c.param[0])).toEqual([
      {
        nPagina: 1,
        nRegPorPagina: 500,
        dDataPosicao: "01/12/2026",
        cExibeTodos: "S",
        codigo_local_estoque: 4154945603,
      },
      {
        nPagina: 2,
        nRegPorPagina: 500,
        dDataPosicao: "01/12/2026",
        cExibeTodos: "S",
        codigo_local_estoque: 4154945603,
      },
    ]);
    expect(fetcher.mock.calls[0][0]).toBe("https://app.omie.com.br/api/v1/estoque/consulta/");
    expect(esperar).toHaveBeenCalledTimes(1);
    expect(CHAMADAS_PERMITIDAS["estoque/consulta/"]).toEqual(["ListarPosEstoque"]);
  });

  it("suporta mais de 2.000 produtos sem estourar o limite de páginas anterior", async () => {
    const esperar = vi.fn(async () => {});
    const fetcher = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      const corpo = JSON.parse(String(init?.body));
      const nPagina = corpo.param[0].nPagina;
      return resposta({
        nPagina,
        nTotPaginas: 5,
        nTotRegistros: 5,
        produtos: [item({ nCodProd: nPagina, cCodigo: `UN00${nPagina}`, nSaldo: 1 })],
      });
    });

    await expect(
      consultarEstoqueOmie(cfg, "2026-12-01", TABELA, { fetcher, esperar }),
    ).resolves.toMatchObject({ lidos: 5 });
    expect(fetcher).toHaveBeenCalledTimes(5);
    expect(esperar).toHaveBeenCalledTimes(4);
  });

  it("recusa resposta sem os campos necessários em vez de mostrar zero", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        resposta({ nPagina: 1, nTotPaginas: 1, nTotRegistros: 1, produtos: [{ outro: 1 }] }),
      );
    await expect(consultarEstoqueOmie(cfg, "2026-12-01", TABELA, { fetcher })).rejects.toThrow(
      "Nenhum valor foi calculado",
    );
  });

  it("recusa envelope sem a lista produtos em vez de convertê-lo em vazio", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        resposta({ nPagina: 1, nTotPaginas: "uma", nTotRegistros: 3, chaveExtra: "valor secreto" }),
      );
    const consulta = consultarEstoqueOmie(cfg, "2026-12-01", TABELA, { fetcher });
    await expect(consulta).rejects.toThrow(
      /formato inesperado.*Campos ausentes ou inválidos: nTotPaginas, produtos.*Chaves recebidas: nPagina, nTotPaginas, nTotRegistros, chaveExtra.*Nenhum valor foi calculado/,
    );
    await expect(consulta).rejects.not.toThrow(/valor secreto/);
  });

  it("preserva o motivo do Omie quando ele responde que não há registros", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      resposta(
        {
          faultcode: "SOAP-ENV:Client-71",
          faultstring: "Não existem registros para a data informada.",
        },
        500,
      ),
    );
    await expect(
      consultarEstoqueOmie(cfg, "2026-12-01", TABELA, { fetcher }),
    ).resolves.toMatchObject({
      linhas: [],
      omie: {
        situacao: "sem_registros",
        mensagem: "Não existem registros para a data informada.",
        totalRegistros: null,
        totalPaginas: null,
      },
    });
  });

  it("distingue a lista realmente vazia e devolve os totais informados", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(resposta({ nPagina: 1, nTotPaginas: 1, nTotRegistros: 0, produtos: [] }));
    await expect(
      consultarEstoqueOmie(cfg, "2026-12-01", TABELA, { fetcher }),
    ).resolves.toMatchObject({
      linhas: [],
      omie: { situacao: "lista_vazia", totalRegistros: 0, totalPaginas: 1 },
    });
  });
});

describe("local de estoque consultado", () => {
  it("usa a Expedição BMK São Paulo por padrão e aceita outro código pelo segredo", () => {
    expect(localEstoqueOmie(undefined)).toBe(LOCAL_ESTOQUE_SAO_PAULO);
    expect(localEstoqueOmie("")).toBe(LOCAL_ESTOQUE_SAO_PAULO);
    expect(localEstoqueOmie("abc")).toBe(LOCAL_ESTOQUE_SAO_PAULO);
    expect(localEstoqueOmie("0")).toBe(LOCAL_ESTOQUE_SAO_PAULO);
    expect(localEstoqueOmie(" 4154945603 ")).toBe(4154945603);
  });
});
