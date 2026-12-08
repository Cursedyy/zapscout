import { describe, expect, it } from "vitest";
import { montarEstoque } from "./mimo-estoque";
import { normalizarNotasRelatorios } from "./mimo-relatorios-omie";
import {
  agregarItensVendidos,
  avisosForaDoTotal,
  categoriasDoCatalogo,
  csvDemanda,
  mesDemandaSchema,
  mesesDemanda,
  montarDemanda,
  ordenarDemanda,
  periodoDoMesDemanda,
  rotuloMes,
  totaisDemanda,
  type DemandaMes,
} from "./mimo-demanda";

// Dados sintéticos: nenhum produto, preço ou quantidade real.
const referencia = [
  { codigo: "M001", produto: "Barra sintética", custo: "1.00", preco: "3.00" },
  { codigo: "M002", produto: "Geleia sintética", custo: null, preco: null },
];
const estoque = (tabela = referencia) =>
  montarEstoque(
    [
      { nCodProd: 1, cCodigo: "UN001", cDescricao: "BARRA SINTÉTICA - UNIDADE", nSaldo: 30, nCMC: 1.2 },
      { nCodProd: 2, cCodigo: "DP001", cDescricao: "BARRA SINTÉTICA - DISPLAY", nSaldo: 2, nCMC: 18 },
      { nCodProd: 3, cCodigo: "M001", cDescricao: "BARRA SINTÉTICA CX C/ 60 UN", nSaldo: 1 },
      { nCodProd: 4, cCodigo: "UN002", cDescricao: "GELEIA SINTÉTICA - UNIDADE", nSaldo: 10, nCMC: 4 },
      { nCodProd: 5, cCodigo: "PRD1", cDescricao: "FARINHA SINTÉTICA 20KG", nSaldo: 5, nCMC: 50 },
      { nCodProd: 6, cCodigo: "PRD2", cDescricao: "ITEM SEM MOVIMENTO", nSaldo: 0 },
    ],
    tabela,
  ).linhas;
const mes = (m: string, itens: [string, number][], extra: Partial<DemandaMes> = {}): DemandaMes => ({
  mes: m,
  inicio: `${m}-01`,
  fim: `${m}-28`,
  fechado: true,
  notas: itens.length,
  itens: itens.map(([codigo, quantidade]) => ({ codigo, produto: `Item ${codigo}`, quantidade })),
  invalidas: 0,
  parciaisSemDetalhe: 0,
  itensSemBase: 0,
  geradoEm: "2026-12-08T12:00:00.000Z",
  ...extra,
});
const hoje = "2026-12-08";
const todosOsMeses = (vendas: Record<string, [string, number][]>) =>
  Object.fromEntries(
    mesesDemanda(hoje).map((m, i) => [m, mes(m, vendas[m] ?? [], { fechado: i > 0 })]),
  );

describe("meses e janelas da demanda", () => {
  it("lista M0 e os 12 meses fechados, atravessando a virada de ano", () => {
    expect(mesesDemanda("2026-12-08")).toEqual([
      "2026-12", "2026-11", "2026-10", "2026-09", "2026-08", "2026-07", "2026-06",
      "2026-05", "2026-04", "2026-03", "2026-02", "2026-01", "2025-12",
    ]);
    expect(mesesDemanda("2027-01-01").slice(0, 3)).toEqual(["2027-01", "2026-12", "2026-11"]);
    expect(mesesDemanda("2027-02-28")[12]).toBe("2026-02");
  });
  it("o mês vigente vai até hoje e os fechados até o último dia (fevereiro e bissexto)", () => {
    expect(periodoDoMesDemanda("2026-12", hoje)).toEqual({ inicio: "2026-12-01", fim: hoje, fechado: false });
    expect(periodoDoMesDemanda("2026-02", hoje)).toEqual({ inicio: "2026-02-01", fim: "2026-02-28", fechado: true });
    expect(periodoDoMesDemanda("2028-02", "2028-03-10")?.fim).toBe("2028-02-29");
    expect(periodoDoMesDemanda("2025-12", hoje)?.fim).toBe("2025-12-31");
  });
  it("recusa mês futuro, mês mais antigo que a janela e formato inválido", () => {
    expect(periodoDoMesDemanda("2027-01", hoje)).toBeNull();
    expect(periodoDoMesDemanda("2025-11", hoje)).toBeNull();
    expect(mesDemandaSchema.safeParse({ mes: "2026-13" }).success).toBe(false);
    expect(mesDemandaSchema.safeParse({ mes: "2026-1" }).success).toBe(false);
    expect(mesDemandaSchema.safeParse({ mes: "2026-11", outro: 1 }).success).toBe(false);
    expect(mesDemandaSchema.parse({ mes: "2026-11" })).toEqual({ mes: "2026-11" });
    expect(rotuloMes("2026-01")).toBe("jan/2026");
  });
});

describe("itens faturados das NF-e (parser compartilhado)", () => {
  const nota = (id: number, det: unknown[], extra: object = {}) => ({
    compl: { nIdNF: id },
    pedido: { cDevolvido: "N", cDevParcial: "N" },
    ide: { nNF: String(id), serie: "1", dEmi: "10/11/2026", tpNF: "1", finNFe: "1", tpAmb: "1", dCan: "", dInut: "", cDeneg: "N" },
    nfDestInt: { nCodCli: 9, cRazao: "Cliente sintético" },
    total: { ICMSTot: { vNF: 100, vFrete: 0, vDesc: 0 } },
    det,
    ...extra,
  });
  const item = (cProd: string, qCom?: number, itemPedido?: object) => ({
    prod: { cProd, xProd: `Produto ${cProd}`, ...(qCom === undefined ? {} : { qCom }) },
    ...(itemPedido ? { itemPedido } : {}),
  });
  const periodo = { inicio: "2026-11-01", fim: "2026-11-30" };

  it("soma por código, abate devolução e ignora canceladas e devolvidas inteiras", () => {
    const r = normalizarNotasRelatorios(
      [
        nota(1, [item("UN001", 10), item("dp001", 2)]),
        nota(2, [item("UN001", 5, { cItemDevolvido: "N", nItemQtdDevolvida: 2 }), item("DP001", 1, { cItemDevolvido: "S", nItemQtdDevolvida: 1 })], { pedido: { cDevolvido: "N", cDevParcial: "S" } }),
        nota(3, [item("UN001", 99)], { ide: { nNF: "3", serie: "1", dEmi: "11/11/2026", tpNF: "1", finNFe: "1", tpAmb: "1", dCan: "12/11/2026", dInut: "", cDeneg: "N" } }),
        nota(4, [item("UN001", 99)], { pedido: { cDevolvido: "S", cDevParcial: "N" } }),
        nota(5, [item("UN001", 99)], { ide: { nNF: "5", serie: "1", dEmi: "11/11/2026", tpNF: "1", finNFe: "4", tpAmb: "1", dCan: "", dInut: "", cDeneg: "N" } }),
      ],
      periodo,
    );
    expect(agregarItensVendidos(r.itensVendidos)).toEqual([
      { codigo: "DP001", produto: "Produto dp001", quantidade: 2 },
      { codigo: "UN001", produto: "Produto UN001", quantidade: 13 },
    ]);
    expect(r.itensSemBase).toBe(0);
  });
  it("item sem código ou sem quantidade é contado, nunca presumido; parcial sem detalhe fica fora", () => {
    const r = normalizarNotasRelatorios(
      [
        nota(1, [item("", 3), item("UN001"), item("UN001", 4)]),
        nota(2, [item("UN001", 50)], { pedido: { cDevolvido: "N", cDevParcial: "S" } }),
      ],
      periodo,
    );
    expect(r.itensVendidos).toEqual([{ sku: "UN001", produto: "Produto UN001", quantidade: 4 }]);
    expect(r.itensSemBase).toBe(2);
    expect(r.notasSku.map((n) => n.id)).toEqual([1]);
  });
});

describe("montarDemanda", () => {
  it("converte display e caixa em unidades e soma as embalagens do mesmo produto", () => {
    const r = montarDemanda({
      hoje,
      meses: todosOsMeses({ "2026-12": [["UN001", 10], ["DP001", 2], ["M001", 1]] }),
      estoque: estoque(),
      referencia,
      base: "arvore",
      agrupar: "produto",
    });
    const barra = r.linhas.find((l) => l.codigo === "M001")!;
    expect(barra.produto).toBe("Barra sintética");
    expect(barra.detalhe).toBe("Itens do Omie: DP001, M001, UN001");
    // Estoque: 30 + 2×15 + 1×60; demanda M0: 10 + 2×15 + 1×60.
    expect(barra.estoque).toEqual({ unidades: 120, custo: 12000, venda: 36000 });
    expect(barra.demanda.m0).toEqual({ unidades: 100, custo: 10000, venda: 30000 });
    expect(barra.demanda.m1).toEqual({ unidades: 0, custo: 0, venda: 0 });
  });
  it("por item mantém cada embalagem, já em unidades", () => {
    const r = montarDemanda({
      hoje,
      meses: todosOsMeses({ "2026-11": [["DP001", 4]] }),
      estoque: estoque(),
      referencia,
      base: "omie",
      agrupar: "item",
    });
    const display = r.linhas.find((l) => l.codigo === "DP001")!;
    expect(display.detalhe).toBe("Display com 15");
    expect(display.demanda.m1).toEqual({ unidades: 60, custo: 7200, venda: 18000 });
    expect(display.estoque).toEqual({ unidades: 30, custo: 3600, venda: 9000 });
  });
  it("L3, L6 e L12 são médias dos meses fechados, com mês sem venda valendo zero e virada de ano", () => {
    const r = montarDemanda({
      hoje,
      meses: todosOsMeses({
        "2026-12": [["UN001", 1000]],
        "2026-11": [["UN001", 30]],
        "2026-09": [["UN001", 60]],
        "2026-06": [["UN001", 90]],
        "2025-12": [["UN001", 120]],
      }),
      estoque: estoque(),
      referencia,
      base: "arvore",
      agrupar: "produto",
    });
    const d = r.linhas.find((l) => l.codigo === "M001")!.demanda;
    expect(d.m0?.unidades).toBe(1000);
    expect(d.m1?.unidades).toBe(30);
    expect(d.l3?.unidades).toBe(30); // (30 + 0 + 60) / 3: M0 não entra
    expect(d.l6?.unidades).toBe(30); // (30 + 60 + 90) / 6
    expect(d.l12?.unidades).toBe(25); // (30 + 60 + 90 + 120) / 12, com dez/2025
    expect(d.l12).toEqual({ unidades: 25, custo: 2500, venda: 7500 });
  });
  it("janela sem todos os meses lidos fica nula, sem média parcial", () => {
    const meses = todosOsMeses({ "2026-11": [["UN001", 30]], "2026-10": [["UN001", 30]] });
    delete (meses as Record<string, unknown>)["2026-09"];
    const r = montarDemanda({ hoje, meses, estoque: estoque(), referencia, base: "arvore", agrupar: "produto" });
    const barra = r.linhas.find((l) => l.codigo === "M001")!;
    expect(barra.demanda.m1?.unidades).toBe(30);
    expect(barra.demanda.l3).toBeNull();
    expect(barra.demanda.l12).toBeNull();
    expect(barra.coberturaMeses).toBeNull();
    expect(r.janelas.l3).toMatchObject({ lidos: 2, total: 3 });
    expect(r.janelas.l12).toMatchObject({ lidos: 11, total: 12 });
    expect(r.mesesLidos).toBe(12);
    expect(totaisDemanda(r.linhas).demanda.l3).toBeNull();
  });
  it("mês fechado lido quando ainda era o vigente não entra nas médias", () => {
    const meses = todosOsMeses({ "2026-11": [["UN001", 30]] });
    meses["2026-11"] = { ...meses["2026-11"], fechado: false };
    const r = montarDemanda({ hoje, meses, estoque: estoque(), referencia, base: "arvore", agrupar: "produto" });
    expect(r.janelas.m1.lidos).toBe(0);
    expect(r.linhas.find((l) => l.codigo === "M001")!.demanda.m1).toBeNull();
  });
  it("sem custo ou sem preço o valor fica nulo, nunca zero; quantidade zero vale zero", () => {
    const r = montarDemanda({
      hoje,
      meses: todosOsMeses({ "2026-11": [["UN002", 6], ["PRD1", 3]] }),
      estoque: estoque(),
      referencia,
      base: "arvore",
      agrupar: "produto",
    });
    const geleia = r.linhas.find((l) => l.codigo === "M002")!;
    expect(geleia.demanda.m1).toEqual({ unidades: 6, custo: null, venda: null });
    expect(geleia.demanda.m0).toEqual({ unidades: 0, custo: 0, venda: 0 });
    const farinha = r.linhas.find((l) => l.codigo === "PRD1")!;
    expect(farinha.grupo).toBe("outros");
    expect(farinha.emUnidades).toBe(false);
    expect(farinha.demanda.m1).toEqual({ unidades: 3, custo: null, venda: null });
    // Na base Omie o insumo tem custo médio.
    const omie = montarDemanda({
      hoje,
      meses: todosOsMeses({ "2026-11": [["PRD1", 3]] }),
      estoque: estoque(),
      referencia,
      base: "omie",
      agrupar: "produto",
    });
    expect(omie.linhas.find((l) => l.codigo === "PRD1")!.demanda.m1?.custo).toBe(15000);
    // Item sem saldo e sem venda não aparece.
    expect(r.linhas.some((l) => l.codigo === "PRD2")).toBe(false);
  });
  it("cobertura = estoque ÷ L3 em meses; L3 zero é sem demanda", () => {
    const r = montarDemanda({
      hoje,
      meses: todosOsMeses({ "2026-11": [["UN001", 60]], "2026-10": [["UN001", 60]], "2026-09": [["DP001", 4]] }),
      estoque: estoque(),
      referencia,
      base: "arvore",
      agrupar: "produto",
    });
    const barra = r.linhas.find((l) => l.codigo === "M001")!;
    expect(barra.demanda.l3?.unidades).toBe(60);
    expect(barra.coberturaMeses).toBe(2);
    const geleia = r.linhas.find((l) => l.codigo === "M002")!;
    expect(geleia.coberturaMeses).toBeNull();
    expect(geleia.semDemandaL3).toBe(true);
  });
  it("produto vendido fora da posição de estoque aparece com preço da Árvore e sem estoque", () => {
    const r = montarDemanda({
      hoje,
      meses: todosOsMeses({ "2026-11": [["DP001", 2], ["XYZ9", 7]] }),
      estoque: null,
      referencia,
      base: "arvore",
      agrupar: "produto",
    });
    const barra = r.linhas.find((l) => l.codigo === "M001")!;
    expect(barra.estoque).toBeNull();
    expect(barra.demanda.m1).toEqual({ unidades: 30, custo: 3000, venda: 9000 });
    expect(barra.avisos).toContain("Sem posição de estoque no Omie");
    expect(barra.coberturaMeses).toBeNull();
    const outro = r.linhas.find((l) => l.codigo === "XYZ9")!;
    expect(outro).toMatchObject({ grupo: "outros", emUnidades: false, estoque: null });
    // Sem posição de estoque não há custo médio do Omie.
    const omie = montarDemanda({ hoje, meses: todosOsMeses({ "2026-11": [["DP001", 2]] }), estoque: null, referencia, base: "omie", agrupar: "produto" });
    expect(omie.linhas[0].demanda.m1).toEqual({ unidades: 30, custo: null, venda: 9000 });
  });
  it("avisa meses fechados sem nenhuma NF e soma as pendências", () => {
    const meses = todosOsMeses({ "2026-11": [["UN001", 1]] });
    meses["2026-11"] = { ...meses["2026-11"], parciaisSemDetalhe: 2, itensSemBase: 1, invalidas: 3 };
    const r = montarDemanda({ hoje, meses, estoque: estoque(), referencia, base: "arvore", agrupar: "produto" });
    expect(r.mesesSemNotas).toHaveLength(11);
    expect(r.mesesSemNotas).not.toContain("2026-11");
    expect(r.mesesSemNotas).not.toContain("2026-12");
    expect(r.pendencias).toEqual({ invalidas: 3, parciaisSemDetalhe: 2, itensSemBase: 1 });
  });
});

describe("totais e CSV da demanda", () => {
  const r = montarDemanda({
    hoje,
    meses: todosOsMeses({ "2026-11": [["UN001", 10], ["UN002", 6], ["PRD1", 3]] }),
    estoque: estoque(),
    referencia,
    base: "arvore",
    agrupar: "produto",
  });
  it("soma unidades só das linhas em unidades e conta o que ficou sem custo ou preço", () => {
    const t = totaisDemanda(r.linhas);
    expect(t.demanda.m1).toEqual({ unidades: 16, foraUnidades: 1, custo: 1000, semCusto: 2, venda: 3000, semPreco: 1 });
    expect(t.estoque).toMatchObject({ unidades: 130, foraUnidades: 1, custo: 12000, venda: 36000 });
  });
  it("gera o CSV com as três medidas por janela e células vazias quando não há base", () => {
    const csv = csvDemanda(r.linhas, "Árvore");
    const [cab, ...linhas] = csv.replace("﻿", "").trim().split("\r\n");
    expect(cab.split(";")).toHaveLength(8 + 15 + 2);
    expect(cab.startsWith("Código;Categoria;Produto;")).toBe(true);
    expect(cab).toContain("Demanda L12 a preço de venda (R$)");
    const barra = linhas.find((l) => l.startsWith("M001;"))!.split(";");
    expect(barra.slice(0, 8)).toEqual(["M001", "", "Barra sintética", "Produto de venda", "Unidades", "120", "120", "360"]);
    expect(barra.slice(11, 14)).toEqual(["10", "10", "30"]);
    const geleia = linhas.find((l) => l.startsWith("M002;"))!.split(";");
    expect(geleia.slice(11, 14)).toEqual(["6", "", ""]);
  });
  it("avisa o que ficou fora do total na medida de cada seletor", () => {
    const t = totaisDemanda(r.linhas);
    const unidades = "1 linha(s) sem embalagem identificada estão na unidade do item no Omie e ficam fora do total";
    // A mesma medida nos dois seletores: um aviso só.
    expect(avisosForaDoTotal(t, { estoque: "unidades", demanda: "unidades" }, "Árvore")).toEqual([
      `${unidades} em unidades.`,
    ]);
    // Estoque em unidades e demanda em R$: cada um com o seu aviso.
    expect(avisosForaDoTotal(t, { estoque: "unidades", demanda: "custo" }, "Árvore")).toEqual([
      `${unidades} do estoque em unidades.`,
      "2 linha(s) sem custo na base Árvore ficam fora do total da demanda a preço de custo.",
    ]);
    expect(avisosForaDoTotal(t, { estoque: "venda", demanda: "unidades" }, "Árvore")).toEqual([
      "1 produto(s) de venda sem preço na Venda Direta ficam fora do total do estoque a preço de venda.",
      `${unidades} da demanda em unidades.`,
    ]);
    const soBarra = totaisDemanda(r.linhas.filter((l) => l.codigo === "M001"));
    expect(avisosForaDoTotal(soBarra, { estoque: "custo", demanda: "venda" }, "Árvore")).toEqual([]);
  });
});

describe("modelo da planilha: código, categoria e medidas separadas", () => {
  // Catálogo sintético do Tira-pedido: a categoria fica na referência M0xx.
  const categorias = [
    { codigo: "M001", categoria: " Barras sintéticas " },
    { codigo: "M002", categoria: "" },
    { codigo: "PRD1", categoria: "Insumos sintéticos" },
  ];
  const montar = (agrupar: "produto" | "item", comCategorias = true) =>
    montarDemanda({
      hoje,
      meses: todosOsMeses({ "2026-11": [["UN001", 10], ["UN002", 6], ["PRD1", 3], ["dp003", 1]] }),
      estoque: estoque(),
      referencia,
      base: "arvore",
      agrupar,
      ...(comCategorias ? { categorias } : {}),
    });
  const categoriaDe = (linhas: ReturnType<typeof montar>["linhas"]) =>
    Object.fromEntries(linhas.map((l) => [l.codigo, l.categoria]));

  it("display e unidade herdam a categoria da caixa; fora do catálogo ou sem categoria fica nulo", () => {
    expect(categoriaDe(montar("item").linhas)).toEqual({
      M001: "Barras sintéticas",
      DP001: "Barras sintéticas",
      UN001: "Barras sintéticas",
      UN002: null, // categoria em branco no catálogo
      DP003: null, // fora do catálogo
      PRD1: "Insumos sintéticos", // código fora do padrão M/DP/UN: vale o próprio código
    });
    expect(categoriaDe(montar("produto").linhas)).toMatchObject({ M001: "Barras sintéticas", M002: null });
    // Sem o catálogo (falha na leitura), a tabela é a mesma, só sem categoria.
    const sem = montar("item", false).linhas;
    expect(sem.map((l) => l.codigo)).toEqual(montar("item").linhas.map((l) => l.codigo));
    expect(sem.every((l) => l.categoria === null)).toBe(true);
  });
  it("lê só código e categoria do catálogo e tolera catálogo ilegível", () => {
    expect(
      categoriasDoCatalogo([{ codigo: "M001", nome: "Barra sintética", categoria: "Barras sintéticas", preco: 100 }]),
    ).toEqual([{ codigo: "M001", categoria: "Barras sintéticas" }]);
    expect(categoriasDoCatalogo(null)).toEqual([]);
    expect(categoriasDoCatalogo([{ codigo: "M001" }])).toEqual([]);
  });
  it("ordena pelo código de referência e, nele, caixa, display e unidade; o resto vem depois", () => {
    expect(montar("item").linhas.map((l) => l.codigo)).toEqual(["M001", "DP001", "UN001", "UN002", "DP003", "PRD1"]);
    expect(montar("produto").linhas.map((l) => l.codigo)).toEqual(["M001", "M002", "DP003", "PRD1"]);
  });
  it("o CSV começa por código e categoria", () => {
    const [, primeira] = csvDemanda(montar("item").linhas, "Árvore").replace("\uFEFF", "").trim().split("\r\n");
    expect(primeira.split(";").slice(0, 3)).toEqual(["M001", "Barras sintéticas", "BARRA SINTÉTICA CX C/ 60 UN"]);
  });
  it("a ordem por demanda usa a medida do seletor da demanda; a cobertura é sempre em unidades", () => {
    // Unidade barata que vende mais (10 × R$ 3) e unidade cara que vende menos (6 × R$ 9).
    const comPreco = [referencia[0], { ...referencia[1], custo: "5.00", preco: "9.00" }];
    const linhas = montarDemanda({
      hoje,
      meses: todosOsMeses({ "2026-11": [["UN001", 10], ["UN002", 6]], "2026-10": [["UN002", 60]] }),
      estoque: estoque(comPreco),
      referencia: comPreco,
      base: "arvore",
      agrupar: "item",
    }).linhas;
    const codigos = (l: typeof linhas) => l.map((x) => x.codigo);
    expect(codigos(ordenarDemanda(linhas, "m1", "unidades")).slice(0, 2)).toEqual(["UN001", "UN002"]);
    expect(codigos(ordenarDemanda(linhas, "m1", "venda")).slice(0, 2)).toEqual(["UN002", "UN001"]);
    // Cobertura: estoque ÷ L3 em unidades (UN001: 30 ÷ 10/3 = 9; UN002: 10 ÷ 22 ≈ 0,45), com qualquer medida.
    expect(linhas.find((l) => l.codigo === "UN001")!.coberturaMeses).toBeCloseTo(9);
    expect(codigos(ordenarDemanda(linhas, "cobertura", "venda")).slice(0, 2)).toEqual(["UN002", "UN001"]);
    expect(codigos(ordenarDemanda(linhas, "cobertura", "venda"))).toEqual(
      codigos(ordenarDemanda(linhas, "cobertura", "unidades")),
    );
    // "codigo" mantém a ordem do modelo; "produto" volta à ordem alfabética, sem alterar a lista original.
    expect(ordenarDemanda(linhas, "codigo", "venda")).toBe(linhas);
    expect(codigos(ordenarDemanda(linhas, "produto", "unidades"))).toEqual(["DP001", "UN001", "M001", "UN002", "PRD1"]);
    expect(codigos(linhas)).toEqual(["M001", "DP001", "UN001", "UN002", "PRD1"]);
  });
});
