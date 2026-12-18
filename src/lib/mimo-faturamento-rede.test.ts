import { describe, expect, it } from "vitest";
import {
  csvFaturamentoRede,
  gerarPdfFaturamentoRede,
  montarFaturamentoRedes,
  type FaturamentoMes,
  type UnidadeRede,
} from "./mimo-faturamento-rede";
import { consultarFaturamentoCnpjMesOmie } from "./mimo-relatorios-omie.server";

const A = "11222333000181",
  A_FILIAL = "11222333000262",
  B = "44555666000181",
  C = "77888999000181";
const loja = (id: string, rede: string, cnpj: string): UnidadeRede => ({
  id,
  nome: rede.toUpperCase(),
  rede,
  cnpj,
  cidade: "Pelotas",
  uf: "RS",
});
const venda = (cnpj: string, centavos: number, cliente = "Razão LTDA") => ({
  cnpj,
  cliente,
  notas: 1,
  centavos,
});
const mes = (
  m: string,
  vendas: FaturamentoMes["vendas"],
  parciaisSemValor: FaturamentoMes["vendas"] = [],
): FaturamentoMes => ({ mes: m, fechado: true, vendas, parciaisSemValor, invalidas: 0 });
const unidades = [
  loja("1", "Bio Mundo", A),
  loja("2", "bio  mundo ", ""),
  loja("3", "Fitland", B),
  loja("4", "", C),
];

describe("faturamento por rede", () => {
  it("soma pelo CNPJ exato, junta grafias da rede e mantém mês sem compra", () => {
    const [bio, fit] = montarFaturamentoRedes(unidades, [
      mes("2026-12", [venda(A, 5000), venda(B, 700)], [venda(A, 1)]),
      mes("2026-11", []),
      mes("2026-10", [venda(A, 2500)]),
    ]);
    expect(bio).toMatchObject({
      rede: "Bio Mundo",
      centavos: 7500,
      notas: 2,
      lojas: 2,
      semCnpj: 1,
      parciaisSemValor: 1,
    });
    expect(bio.porMes.map((m) => [m.mes, m.centavos])).toEqual([
      ["2026-10", 2500],
      ["2026-11", 0],
      ["2026-12", 5000],
    ]);
    expect(fit).toMatchObject({ rede: "Fitland", centavos: 700 });
    expect(csvFaturamentoRede(bio)).not.toContain("Fitland");
  });

  it("cliente parecido só vai para conferência, nunca para o total", () => {
    const [bio, fit] = montarFaturamentoRedes(unidades, [
      mes("2026-12", [venda(A, 100), venda(A_FILIAL, 900), venda(C, 50, "Bio Mundo Centro")]),
    ]);
    expect(bio.centavos).toBe(100);
    expect(bio.conferir.map((c) => c.cnpj)).toEqual([A_FILIAL, C]);
    expect(fit.conferir).toEqual([]);
  });

  it("lê um mês do Omie, sem frete e sem levar pessoa física", async () => {
    const nota = (id: number, doc: string) => ({
      compl: { nIdNF: id },
      ide: { nNF: String(id), serie: "1", dEmi: "10/11/2026", tpNF: "1", finNFe: "1", tpAmb: "1" },
      nfDestInt: { nCodCli: id, cRazao: "Cliente", cnpj_cpf: doc },
      total: { ICMSTot: { vNF: 100, vFrete: 10, vDesc: 0 } },
    });
    const fetcher = (async () =>
      new Response(
        JSON.stringify({
          total_de_paginas: 1,
          nfCadastro: [nota(1, "11.222.333/0001-81"), nota(2, A), nota(3, "123.456.789-01")],
        }),
      )) as typeof fetch;
    const cfg = {
      appKey: "x",
      secret: "y",
      empresaId: "00000000-0000-4000-8000-000000000001",
      modo: "simulacao" as const,
    };
    const deps = { fetcher, hoje: "2026-12-18" };
    const r = await consultarFaturamentoCnpjMesOmie(cfg, "2026-11", deps);
    expect(r.vendas).toEqual([{ cnpj: A, cliente: "Cliente", notas: 2, centavos: 18000 }]);
    await expect(consultarFaturamentoCnpjMesOmie(cfg, "2027-01", deps)).rejects.toThrow("12 meses");
  });

  it("gera o PDF da rede, com várias páginas quando há muitas lojas", async () => {
    const muitas = Array.from({ length: 90 }, (_, i) =>
      loja(String(i), "Bio Mundo", String(10 ** 13 + i)),
    );
    const [bio] = montarFaturamentoRedes(muitas, [
      mes("2026-11", []),
      mes(
        "2026-12",
        muitas.map((u) => venda(u.cnpj, 123456)),
      ),
    ]);
    const pdf = await gerarPdfFaturamentoRede(bio, "18/12/2026");
    const texto = Buffer.from(await pdf.arrayBuffer()).toString("latin1");
    expect(texto.startsWith("%PDF")).toBe(true);
    expect(texto.match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
  });
});
