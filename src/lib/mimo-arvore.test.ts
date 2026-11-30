import { describe, expect, it } from "vitest";
import {
  CANAIS_ARVORE,
  aplicarEtapa,
  arvoreSchema,
  calcularLinha,
  comparativoDiretoIndireto,
  compararCanais,
  matrizPrecos,
  resumoPorCanal,
  revisarImportacao,
  type Arvore,
} from "./mimo-arvore";
import { lerXlsx, planilhaParaArvore } from "./mimo-arvore-planilha";
import { lerNumero, mostrarNumero } from "@/components/mimo-arvore-campos";

// Dados fictícios: o repositório é público e nunca recebe custos reais.
const CANAIS_PLANILHA = [
  "VENDA DIRETA",
  "DISTRIBUIDOR",
  "TELE VENDAS",
  "E-COMMERCE",
  "MARKETPLACE",
  "TIKTOK SHOP",
];
const PCT = [
  [0.1, 0, 0.1, 0.05, 0.05, 0],
  [0.1, 0, 0.1, 0.05, 0, 0],
  [0.1, 0, 0, 0.04, 0, 0],
  [0.1, 0, 0, 0, 0, 0.02],
  [0.1, 0, 0, 0, 0, 0.3],
  [0.1, 0, 0.05, 0.05, 0.05, 0.05],
];

type Celula = string | number | { v: number | null; f: string };
function folha(linhas: Record<string, Celula>) {
  const xml = Object.entries(linhas)
    .map(([ref, c]) => {
      if (typeof c === "string")
        return `<c r="${ref}" t="inlineStr"><is><t>${c.replace(/&/g, "&amp;")}</t></is></c>`;
      if (typeof c === "number") return `<c r="${ref}"><v>${c}</v></c>`;
      return `<c r="${ref}"><f>${c.f}</f>${c.v === null ? "" : `<v>${c.v}</v>`}</c>`;
    })
    .join("");
  return `<worksheet><sheetData><row>${xml}</row></sheetData></worksheet>`;
}

async function zip(arquivos: Record<string, string>, comprimir: string[] = []) {
  const partes: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let pos = 0;
  for (const [nome, texto] of Object.entries(arquivos)) {
    const bruto = new TextEncoder().encode(texto);
    const metodo = comprimir.includes(nome) ? 8 : 0;
    const dados =
      metodo === 8
        ? new Uint8Array(
            await new Response(
              new Blob([bruto]).stream().pipeThrough(new CompressionStream("deflate-raw")),
            ).arrayBuffer(),
          )
        : bruto;
    const n = new TextEncoder().encode(nome);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(8, metodo, true);
    local.setUint32(18, dados.length, true);
    local.setUint32(22, bruto.length, true);
    local.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(10, metodo, true);
    c.setUint32(20, dados.length, true);
    c.setUint32(24, bruto.length, true);
    c.setUint16(28, n.length, true);
    c.setUint32(42, pos, true);
    partes.push(new Uint8Array(local.buffer), n, dados);
    central.push(new Uint8Array(c.buffer), n);
    pos += 30 + n.length + dados.length;
  }
  const tamanhoCentral = central.reduce((t, p) => t + p.length, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true);
  fim.setUint16(10, Object.keys(arquivos).length, true);
  fim.setUint32(12, tamanhoCentral, true);
  fim.setUint32(16, pos, true);
  const tudo = [...partes, ...central, new Uint8Array(fim.buffer)];
  const out = new Uint8Array(tudo.reduce((t, p) => t + p.length, 0));
  let o = 0;
  for (const p of tudo) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function planilha(opcoes: { semValor?: boolean; ambos?: boolean } = {}) {
  const arvore: Record<string, Celula> = {
    A1: "ÁRVORE COMERCIAL DE PREÇOS | MiMo",
    A5: "Código",
    B5: "Produto",
    C5: "Canal",
    D5: "Custo Fábrica",
    E5: "Preço MiMo",
    P5: "Preço Final Sugerido",
    Q5: "Observação",
  };
  let r = 6;
  for (const [codigo, produto, custo] of [
    ["X001", "PRODUTO TESTE A", 2],
    ["X002", "PRODUTO TESTE B & C", 4],
    ["X003", "PRODUTO SEM CUSTO", null],
  ] as const)
    CANAIS_PLANILHA.forEach((canal, i) => {
      arvore[`A${r}`] = codigo;
      arvore[`B${r}`] = produto;
      arvore[`C${r}`] = canal;
      if (custo !== null) {
        arvore[`D${r}`] = custo;
        arvore[`E${r}`] =
          i === 1 ? { v: opcoes.semValor ? null : custo * 2.25, f: `D${r}*225%` } : custo * 2 + i;
      }
      if (canal === "E-COMMERCE" && custo !== null) arvore[`P${r}`] = custo * 4;
      if (codigo === "X001" && i === 0) arvore[`Q${r}`] = "Rever em dezembro";
      r++;
    });
  const parametros: Record<string, Celula> = {
    A4: "Canal",
    B4: "Impostos %",
    C4: "FIDC %",
    D4: "Logística %",
    E4: "Comissão Rep. %",
    F4: "RSNF %",
    G4: "Outros %",
    H4: "Total Variáveis %",
  };
  CANAIS_PLANILHA.forEach((c, i) => {
    parametros[`A${5 + i}`] = c;
    PCT[i].forEach((v, k) => (parametros[`${"BCDEFG"[k]}${5 + i}`] = v));
  });
  const formacao: Record<string, Celula> = {
    A3: "UF",
    B3: "RS",
    D3: "CLIENTE",
    E3: "Loja Teste",
    A6: "Margem Varejo %",
    C6: "Markup Varejo %",
    D6: 0.5,
    E6: "Margem Distrib. %",
    F6: 0.2,
    G6: "Markup Distrib. %",
    I6: "Margem Varejo %",
    K6: "Markup Varejo %",
    L6: 0.4,
  };
  if (opcoes.ambos) formacao.B6 = 0.3;
  const abas = ["ARVORE COMERCIAL", "PARAMETROS CANAL", "FORMACAO POR CANAL"];
  return zip(
    {
      "xl/workbook.xml": `<workbook><sheets>${abas
        .map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join("")}</sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships>${abas
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="x" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join("")}</Relationships>`,
      "xl/worksheets/sheet1.xml": folha(arvore),
      "xl/worksheets/sheet2.xml": folha(parametros),
      "xl/worksheets/sheet3.xml": folha(formacao),
    },
    ["xl/worksheets/sheet1.xml"],
  );
}

async function importar(opcoes?: Parameters<typeof planilha>[0]) {
  return planilhaParaArvore(await lerXlsx(await planilha(opcoes)), "Arvore_Teste.xlsx");
}

describe("importação da planilha", () => {
  it("lê as abas pelo cabeçalho, usa os valores calculados e mapeia os canais", async () => {
    const r = await importar();
    expect(r.erros).toEqual([]);
    const a = r.dados!;
    expect(a.nome).toBe("Arvore_Teste");
    expect(a.linhas).toHaveLength(18);
    expect(a.canais.map((c) => c.canal)).toEqual([...CANAIS_ARVORE]);
    expect(a.canais[5]).toMatchObject({ canal: "TikTok Shop", logistica: "0.05", outros: "0.05" });
    const dist = a.linhas.find((l) => l.codigo === "X001" && l.canal === "Distribuidor")!;
    expect(dist.preco).toBe("4.5");
    expect(a.linhas.find((l) => l.codigo === "X002")!.produto).toBe("PRODUTO TESTE B & C");
    expect(a.linhas.find((l) => l.canal === "E-commerce")!.sugerido).toBe("8");
    expect(a.linhas[0].observacao).toBe("Rever em dezembro");
    const semCusto = a.linhas.filter((l) => l.codigo === "X003");
    expect(semCusto.every((l) => l.custo === null && l.preco === null)).toBe(true);
    expect(a.formacao).toEqual({
      uf: "RS",
      cliente: "Loja Teste",
      varejoDireto: { modo: "markup", taxa: "0.5" },
      distribuidor: { modo: "margem", taxa: "0.2" },
      varejoIndireto: { modo: "markup", taxa: "0.4" },
    });
    expect(arvoreSchema.safeParse(a).success).toBe(true);
  });

  it("recusa fórmula sem valor salvo e margem e markup na mesma etapa", async () => {
    expect((await importar({ semValor: true })).erros[0]).toMatch(/fórmula sem valor/);
    expect((await importar({ ambos: true })).erros[0]).toMatch(/margem OU markup/);
  });

  it("explica arquivo que não é xlsx ou sem as abas do modelo", async () => {
    await expect(lerXlsx(new Uint8Array([1, 2, 3]))).rejects.toThrow(/não é uma planilha/);
    const vazio = await zip({
      "xl/workbook.xml": `<workbook><sheets><sheet name="Outra" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      "xl/worksheets/sheet1.xml": folha({ A1: "x" }),
    });
    expect(planilhaParaArvore(await lerXlsx(vazio), "x.xlsx").erros[0]).toMatch(/ARVORE COMERCIAL/);
  });
});

describe("cálculos", () => {
  let a: Arvore;
  it("margem MiMo = preço − custo − preço × variáveis do canal", async () => {
    a = (await importar()).dados!;
    const vd = a.linhas.find((l) => l.codigo === "X001" && l.canal === "Venda Direta")!;
    // preço 4, custo 2, variáveis 30% → 4 − 2 − 1,2 = 0,8 (20%)
    expect(calcularLinha(vd, a.canais[0])).toEqual({
      variaveisPct: "0.3",
      variaveis: "1.2",
      margem: "0.8",
      margemPct: "0.2",
      pendente: null,
    });
    const x3 = a.linhas.find((l) => l.codigo === "X003")!;
    expect(calcularLinha(x3, a.canais[0])).toMatchObject({
      margem: null,
      pendente: "Sem custo e preço",
    });
  });

  it("margem divide e markup multiplica; margem de 100% não gera preço", () => {
    expect(aplicarEtapa("10", { modo: "markup", taxa: "0.5" })).toBe("15");
    expect(aplicarEtapa("8", { modo: "margem", taxa: "0.2" })).toBe("10");
    expect(aplicarEtapa("8", { modo: "margem", taxa: "1" })).toBeNull();
    expect(aplicarEtapa(null, { modo: "markup", taxa: "0.5" })).toBeNull();
  });

  it("compara direto e indireto até o consumidor", () => {
    const c = comparativoDiretoIndireto(a);
    const x1 = c.linhas[0];
    // Direto: 4 × 1,5 = 6. Indireto: 4,5 ÷ 0,8 = 5,625 → × 1,4 = 7,875.
    expect(x1.direto.consumidor).toBe("6");
    expect(x1.indireto.distVarejo).toBe("5.625");
    expect(x1.indireto.consumidor).toBe("7.875");
    expect(x1.difConsumidor).toBe("1.875");
    expect(x1.menorConsumidor).toBe("direto");
    expect(c.linhas[2].melhorMargem).toBeNull();
    expect(c.resumo.consumidorDireto).toBe(2);
  });

  it("simula canais com ajustes e média só de produtos completos", () => {
    const r = compararCanais(
      a,
      { canal: "Venda Direta", ajustePreco: "0.1", ajusteConsumidor: "0" },
      { canal: "E-commerce", ajustePreco: "0", ajusteConsumidor: "-0.1" },
    );
    expect(r.linhas[0].a.preco).toBe("4.4");
    expect(r.linhas[0].b.consumidor).toBe("7.2");
    expect(r.linhas[2].a.preco).toBeNull();
    // Preço MiMo médio A: (4,4 + 8,8) ÷ 2 = 6,6 (o produto sem custo fica fora).
    expect(r.resumo.a.preco).toBe("6.6");
  });

  it("matriz compara dois canais por produto", () => {
    const m = matrizPrecos(a, "Venda Direta", "Distribuidor");
    expect(m.linhas[0].precos["TikTok Shop"]).toBe("9");
    expect(m.linhas[0].dif).toBe("0.5");
    expect(m.linhas[0].difPct).toBe("0.125");
    expect(resumoPorCanal(a)[0]).toMatchObject({ completas: 2, total: 3 });
  });

  it("revisão mostra novas, alteradas, removidas e pendências", () => {
    const nova = structuredClone(a);
    nova.linhas[0].preco = "5";
    nova.linhas.pop();
    const rv = revisarImportacao(nova, a);
    expect(rv).toMatchObject({ novas: 0, alteradas: 1, removidas: 1, canaisAlterados: 0 });
    expect(rv.avisos[0]).toMatch(/X003/);
  });
});

it("entrada aceita vírgula, ponto decimal e milhar", () => {
  expect(lerNumero("2,90", "moeda")).toBe("2.9");
  expect(lerNumero("2.90", "moeda")).toBe("2.9");
  expect(lerNumero("1.234,5", "moeda")).toBe("1234.5");
  expect(lerNumero("15,65", "pct")).toBe("0.1565");
  expect(lerNumero("-10", "ajuste")).toBe("-0.1");
  expect(lerNumero("-10", "pct")).toBeUndefined();
  expect(lerNumero("", "moeda")).toBeNull();
  expect(lerNumero("abc", "moeda")).toBeUndefined();
});

it("só administração e gestão abrem a Árvore Comercial (custos e margens)", async () => {
  const { podeAbrirPagina } = await import("./mimo-acesso");
  for (const papel of ["vendedor", "marketing", "administrativo"] as const)
    expect(podeAbrirPagina(papel, "/mimo/arvore-comercial")).toBe(false);
  for (const papel of ["administrador", "gestor"] as const)
    expect(podeAbrirPagina(papel, "/mimo/arvore-comercial")).toBe(true);
});

it("campo de dinheiro mostra sempre os centavos", () => {
  expect(mostrarNumero("14.2", "moeda")).toBe("14,20");
  expect(mostrarNumero("3.9124", "moeda")).toBe("3,9124");
  expect(mostrarNumero("0.5", "pct")).toBe("50");
  expect(mostrarNumero(null, "moeda")).toBe("");
});
