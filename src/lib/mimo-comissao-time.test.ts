import { describe, expect, it } from "vitest";
import {
  apurarComissoes,
  comissaoCentavos,
  csvComissaoTime,
  diaEmSaoPaulo,
  mesesDoPeriodo,
  TAXAS_PADRAO,
  taxasDoMes,
  type MetaComissao,
  type PedidoComissao,
} from "./mimo-comissao-time";

// Dados sintéticos.
const A = "00000000-0000-4000-8000-0000000000aa";
const B = "00000000-0000-4000-8000-0000000000bb";
const nomes = new Map([
  [A, "Vendedor A"],
  [B, "Vendedor B"],
]);
const p = (o: Partial<PedidoComissao>): PedidoComissao => ({
  total: 100_00,
  status: "faturado",
  responsavelId: A,
  forma: "pix",
  mes: "2026-01-01",
  noPeriodo: true,
  ...o,
});
const meta = (
  vendedorId: string,
  vigenteDesde: string,
  metaCentavos: number | null,
): MetaComissao => ({
  vendedorId,
  vigenteDesde,
  metaCentavos,
  versao: 1,
});

describe("comissão do time por forma de pagamento", () => {
  it("separa o faturado por forma e aplica a taxa base sem meta", () => {
    const [l] = apurarComissoes(
      [
        p({ forma: "pix", total: 1000_00 }),
        p({ forma: "cartao", total: 2000_00 }),
        p({ forma: "boleto", total: 3000_00 }),
        p({ forma: "boleto", total: 500_00, status: "confirmado" }),
        p({ forma: "pix", total: 999_00, status: "rascunho" }),
        p({ forma: "pix", total: 999_00, status: "cancelado" }),
      ],
      nomes,
      [],
      [],
    );
    expect(l.faturadoForma).toEqual({ pix: 1000_00, cartao: 2000_00, boleto: 3000_00 });
    expect(l.valor).toBe(6500_00);
    expect(l.comissaoForma).toEqual({ pix: 30_00, cartao: 60_00, boleto: 60_00 });
    expect(l.comissao).toBe(150_00);
    expect(l.bateu).toBe("sem meta");
    expect(l.meta).toBeNull();
    expect(l.cancelados).toBe(1);
  });

  it("meta medida sobre o vendido: bater muda todo o faturado do mês para a taxa de meta", () => {
    const pedidos = [
      p({ forma: "pix", total: 1000_00 }),
      p({ forma: "boleto", total: 1000_00 }),
      p({ forma: "cartao", total: 1000_00, status: "confirmado" }), // conta para a meta, não para a comissão
    ];
    const [bateu] = apurarComissoes(pedidos, nomes, [], [meta(A, "2026-01-01", 3000_00)]);
    expect(bateu.realizadoMeta).toBe(3000_00);
    expect(bateu.bateu).toBe("sim");
    expect(bateu.atingidoBps).toBe(10000);
    expect(bateu.comissaoForma).toEqual({ pix: 50_00, cartao: 0, boleto: 40_00 });
    const [naoBateu] = apurarComissoes(pedidos, nomes, [], [meta(A, "2026-01-01", 3000_01)]);
    expect(naoBateu.bateu).toBe("nao");
    expect(naoBateu.comissaoForma).toEqual({ pix: 30_00, cartao: 0, boleto: 20_00 });
  });

  it("apura cada mês separadamente e usa o mês inteiro para a meta", () => {
    const pedidos = [
      p({ mes: "2026-01-01", total: 2000_00, noPeriodo: false }), // fora do período: só meta
      p({ mes: "2026-01-01", total: 1000_00 }),
      p({ mes: "2026-02-01", total: 1000_00 }),
    ];
    const [l] = apurarComissoes(pedidos, nomes, [], [meta(A, "2025-12-01", 2500_00)]);
    expect(l.faturado).toBe(2000_00);
    expect(l.meses.map((m) => [m.mes, m.bateu])).toEqual([
      ["2026-01-01", true],
      ["2026-02-01", false],
    ]);
    expect(l.comissaoForma?.pix).toBe(50_00 + 30_00);
    expect(l.bateu).toBe("parcial");
    expect(l.meta).toBe(5000_00);
    expect(l.realizadoMeta).toBe(4000_00);
  });

  it("usa taxas e metas vigentes no mês e meta nula volta a 'sem meta'", () => {
    const taxas = [
      { ...TAXAS_PADRAO, vigenteDesde: "2000-01-01", versao: 1 },
      { ...TAXAS_PADRAO, vigenteDesde: "2026-02-01", pixBps: 100, versao: 1 },
    ];
    expect(taxasDoMes(taxas, "2026-01-01").pixBps).toBe(300);
    expect(taxasDoMes(taxas, "2026-03-01").pixBps).toBe(100);
    const metas = [meta(A, "2026-01-01", 1_00), meta(A, "2026-02-01", null)];
    const [l] = apurarComissoes([p({ mes: "2026-03-01" })], nomes, taxas, metas);
    expect(l.bateu).toBe("sem meta");
    expect(l.comissao).toBe(1_00);
  });

  it("pedido sem responsável e forma desconhecida não geram comissão", () => {
    const linhas = apurarComissoes(
      [p({ responsavelId: null }), p({ responsavelId: B, forma: null, total: 50_00 })],
      nomes,
      [],
      [],
    );
    const sem = linhas.find((l) => l.responsavelId === null)!;
    expect(sem.nome).toBe("Sem responsável");
    expect(sem.comissao).toBeNull();
    const b = linhas.find((l) => l.responsavelId === B)!;
    expect(b.faturadoSemForma).toBe(50_00);
    expect(b.comissao).toBe(0);
  });

  it("vendedor só com pedidos fora do período não aparece", () => {
    expect(apurarComissoes([p({ noPeriodo: false })], nomes, [], [])).toEqual([]);
  });

  it("arredonda meio centavo para cima, em inteiros", () => {
    expect(comissaoCentavos(50, 300)).toBe(2);
    expect(comissaoCentavos(49, 300)).toBe(1);
    expect(comissaoCentavos(Number.MAX_SAFE_INTEGER, 500)).toBe(450359962737050);
  });
});

describe("período e fuso", () => {
  it("lista os meses que o período toca, virando o ano", () => {
    expect(mesesDoPeriodo("2025-12-15", "2026-02-03")).toEqual({
      meses: ["2025-12-01", "2026-01-01", "2026-02-01"],
      buscarDe: "2025-12-01",
      buscarAte: "2026-02-28",
    });
  });
  it("data de criação no fuso de São Paulo", () => {
    expect(diaEmSaoPaulo("2026-12-01T02:59:00Z")).toBe("2026-11-30");
    expect(diaEmSaoPaulo("2026-12-01T03:00:00Z")).toBe("2026-12-01");
  });
});

describe("CSV", () => {
  it("neutraliza fórmulas, usa vírgula decimal e não leva IDs", () => {
    const linhas = apurarComissoes(
      [p({ total: 1234_56 })],
      new Map([[A, '=HYPERLINK("x")']]),
      [],
      [],
    );
    const csv = csvComissaoTime(linhas, "2026-01-01", "2026-01-31", TAXAS_PADRAO);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain("1234,56");
    expect(csv).toContain("37,04");
    expect(csv).not.toContain(A);
    expect(csv).toContain("Valores só de produtos");
  });
});
