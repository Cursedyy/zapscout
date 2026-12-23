import { describe, expect, it } from "vitest";
import { lerXlsx } from "./mimo-arvore-planilha";
import { gerarExcelPedido, linhasExcelPedido, type CelulaExcel } from "./mimo-pedido-excel";
import {
  assinaturaFrete,
  calcularPedido,
  novoPedido,
  type ItemPedido,
  type Pedido,
  type PedidoSalvo,
} from "./mimo-pedido";

const item = (id: string, extra: Partial<ItemPedido> = {}): ItemPedido => ({
  id,
  codigo: "M004",
  nome: "Bolo <Chocolate> & cacau",
  unidade: "Unidade",
  tipo: "misturinha",
  quantidade: 7,
  precoOriginal: 1017,
  precoNegociado: 1017,
  desconto: { modo: "percentual", valor: 0 },
  brinde: false,
  custoInterno: 4321,
  pesoG: 300,
  ...extra,
});
const itens = [
  item("a", { desconto: { modo: "percentual", valor: 333 } }),
  item("b", { quantidade: 3, precoNegociado: 5670, desconto: { modo: "fixo", valor: 1001 } }),
  item("c", { quantidade: 2, brinde: true }),
];
function salvo(doc: Partial<Pedido> = {}, frete = 0): PedidoSalvo {
  let documento: Pedido = { ...novoPedido(), cliente: "Cliente", itens, ...doc };
  if (frete)
    documento = {
      ...documento,
      fretePagador: documento.fretePagador ?? "cliente",
      cotacaoId: "q",
      cotacoes: [
        {
          id: "q",
          modalidade: "x",
          prazo: "x",
          modo: "remessa",
          valor: frete,
          valoresVolumes: {},
          assinatura: assinaturaFrete(documento),
          registradaEm: "2026-12-01T12:00:00Z",
          oficial: true,
        },
      ],
    };
  const { total, produtos } = calcularPedido(documento);
  return {
    id: "p",
    numero: 42,
    versao: 1,
    empresa_id: "e",
    lead_id: "l",
    documento,
    pix: null,
    recebimentos: [],
    created_at: "2026-12-01T12:00:00Z",
    updated_at: "2026-12-01T12:00:00Z",
    total,
    produtos,
    frete,
    status: "confirmado",
  };
}
const pagamento = (extra: Partial<Pedido["pagamento"]>) => ({
  pagamento: { ...novoPedido().pagamento, ...extra },
});

/** Recalcula cada fórmula a partir das células, como o Excel, sem usar os resultados gravados. */
function recalcular(linhas: CelulaExcel[][]) {
  const limpo = (x: number) => Number(x.toPrecision(15));
  const ROUND = (x: number, n: number) =>
    (Math.sign(x) * Math.round(limpo(Math.abs(x) * 10 ** n))) / 10 ** n;
  const ROUNDUP = (x: number, n: number) => Math.ceil(limpo(x * 10 ** n)) / 10 ** n;
  const SUM = (c: string, de: number, ate: number) => {
    let t = 0;
    for (let l = de; l <= ate; l++) t += celula(c, l);
    return t;
  };
  const celula = (c: string, l: number): number => {
    const x = linhas[l - 1]?.[c.charCodeAt(0) - 65];
    if (!x) return 0;
    if (typeof x.v === "string") throw Error(`${c}${l} é texto`);
    if (!x.f) return x.v;
    const js = x.f
      .replace(/SUM\(([A-Z])(\d+):[A-Z](\d+)\)/g, "SUM('$1',$2,$3)")
      .replace(/\b([A-K])(\d+)\b/g, "celula('$1',$2)");
    return new Function("celula", "SUM", "ROUND", "ROUNDUP", "INT", "MOD", "IF", `return ${js}`)(
      celula,
      SUM,
      ROUND,
      ROUNDUP,
      Math.floor,
      (a: number, b: number) => a % b,
      (c: boolean, a: number, b: number) => (c ? a : b),
    );
  };
  return celula;
}
function conferir(pedido: PedidoSalvo) {
  const linhas = linhasExcelPedido(pedido);
  const celula = recalcular(linhas);
  linhas.forEach((linha, l) =>
    linha.forEach((c, k) => {
      if (c?.f) expect(celula(String.fromCharCode(65 + k), l + 1), c.f).toBeCloseTo(+c.v, 7);
    }),
  );
  const doRotulo = (rotulo: string) => {
    const l = linhas.findIndex((x) => x[8]?.v === rotulo);
    return l < 0 ? null : Math.round(celula("K", l + 1) * 100);
  };
  const r = calcularPedido(pedido.documento);
  expect(doRotulo("Produtos com desconto")).toBe(r.produtos);
  expect(doRotulo("Total do pedido")).toBe(r.total);
  expect(doRotulo("Soma das parcelas")).toBe(r.aCobrar);
  r.parcelas.forEach((v, i) =>
    expect(doRotulo(`Parcela ${i + 1} de ${r.parcelas.length}`)).toBe(v),
  );
  return { linhas, doRotulo };
}

describe("Excel do pedido", () => {
  it.each<[string, Partial<Pedido>, number]>([
    [
      "Pix com 5% e SUFRAMA",
      {
        descontoGeral: { modo: "percentual", valor: 500 },
        descontoPixAutomatico: true,
        suframa: { inscricao: "", bps: 700 },
      },
      3390,
    ],
    ["desconto geral em reais", { descontoGeral: { modo: "fixo", valor: 1234 } }, 0],
    ["cartão com taxa repassada", pagamento({ forma: "cartao", parcelas: 7, taxaBps: 589 }), 2500],
    ["cartão sem juros", pagamento({ forma: "cartao", parcelas: 3, semJurosAte: 3 }), 2500],
    [
      "boleto com entrada e frete antecipado",
      {
        ...pagamento({ forma: "boleto", diasBoleto: ["14", "21", "28"], entrada: 5000 }),
        fretePagoAntecipado: true,
      },
      2501,
    ],
    ["frete da MiMo", { fretePagador: "mimo" }, 2500],
  ])("fórmulas batem com o cálculo do painel: %s", (_, doc, frete) => {
    conferir(salvo(doc, frete));
  });

  it("não perde nem ganha centavo em valores variados", () => {
    for (let k = 1; k <= 300; k++)
      conferir(
        salvo({
          itens: [
            item("a", {
              quantidade: (k % 17) + 1,
              precoNegociado: k * 37 + 5,
              desconto: { modo: "percentual", valor: (k * 125) % 5000 },
            }),
          ],
          descontoGeral: { modo: "percentual", valor: (k * 50) % 1500 },
          ...pagamento({ forma: "cartao", parcelas: (k % 12) + 1, taxaBps: (k * 31) % 900 }),
        }),
      );
  });

  it("bonificação sai com preço zero e o total salvo diferente fica visível", () => {
    const { linhas, doRotulo } = conferir({ ...salvo(), total: 99 });
    const bonificado = linhas.find((l) => l[4]?.v === "Bonificação")!;
    expect([bonificado[6]?.v, bonificado[10]?.v]).toEqual([0, 0]);
    expect(doRotulo("Total salvo no painel")).toBe(99);
    expect(JSON.stringify(linhas)).not.toContain("4321");
  });

  it("todo produto sai com os códigos para PROCV, mesmo com unidade fora do padrão", () => {
    const linhas = linhasExcelPedido(
      salvo({
        itens: [
          item("a", { codigo: "M001", unidade: "Display 12 un" }),
          item("b"),
          item("c", { unidade: "Pote" }),
          item("d", { codigo: "BR:abc", brinde: true }),
        ],
      }),
    );
    const inicio = linhas.findIndex((l) => l[0]?.v === "Código") + 1;
    expect(linhas.slice(inicio, inicio + 4).map((l) => [l[0]?.v, l[1]?.v])).toEqual([
      ["DP001", "M001"],
      ["UN004", "M004"],
      ["M004", "M004"],
      ["", ""],
    ]);
  });

  it("gera um .xlsx que abre, com fórmulas e texto escapado", async () => {
    const blob = await gerarExcelPedido(salvo({ cliente: "Loja \u0001<A> & B" }));
    const aba = (await lerXlsx(new Uint8Array(await blob.arrayBuffer()))).get("Pedido 42")!;
    const celulas = [...aba.values()];
    expect(aba.get("B3")?.valor).toBe("Loja <A> & B");
    expect(celulas.some((c) => c.valor === "Bolo <Chocolate> & cacau")).toBe(true);
    expect(celulas.filter((c) => c.formula).length).toBeGreaterThan(10);
  });
});
