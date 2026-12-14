import { describe, expect, it } from "vitest";
import {
  agendaPagamentos,
  csvComissoesNf,
  dataPagamentoComissao,
  datasPagamento,
  filtrarComissoesNf,
  lancamentoComissaoNfSchema,
  montarComissoesNf,
  normalizarNotasComissao,
  normalizarPedidosComissao,
  normalizarTitulosComissao,
  normalizarVendedoresOmie,
  periodoPadraoComissoes,
  repartirCentavos,
  totaisComissoesNf,
  type DadosOmieComissoes,
  type LancamentoComissaoNf,
} from "./mimo-representantes-comissoes-nf";

// Dados 100% sintéticos (nomes, CNPJs e códigos inventados).
const R1 = "10000000-0000-4000-8000-0000000000a1",
  R2 = "10000000-0000-4000-8000-0000000000a2";
const reps = [
  { id: R1, nome: "Rep Sintético Um", comissao_bps: 500 },
  { id: R2, nome: "Rep Sintético Dois", comissao_bps: 350 },
];
const PERIODO = { de: "2026-08-01", ate: "2026-12-09" };

const nfBruta = (
  o: Partial<{
    id: number;
    nNF: string;
    dEmi: string;
    dSaiEnt: string;
    pedido: number;
    chave: string;
    vProd: number;
    vDesc: number;
    vNF: number;
    finNFe: string;
    dCan: string;
    cliente: number;
    razao: string;
  }>,
) => ({
  compl: { nIdNF: o.id ?? 1, nIdPedido: o.pedido ?? 0, cChaveNFe: o.chave ?? "" },
  ide: {
    nNF: o.nNF ?? "00000001",
    serie: "001",
    dEmi: o.dEmi ?? "04/08/2026",
    dSaiEnt: o.dSaiEnt ?? o.dEmi ?? "04/08/2026",
    tpNF: "1",
    finNFe: o.finNFe ?? "1",
    tpAmb: "1",
    dCan: o.dCan ?? "",
    dInut: "",
    cDeneg: "N",
  },
  nfDestInt: {
    nCodCli: o.cliente ?? 501,
    cnpj_cpf: "11.222.333/0001-81",
    cRazao: o.razao ?? "MERCADO ALFA &amp; CIA LTDA",
  },
  total: {
    ICMSTot: { vProd: o.vProd ?? 1000, vDesc: o.vDesc ?? 0, vNF: o.vNF ?? o.vProd ?? 1000 },
  },
});

describe("normalização do Omie", () => {
  it("valor dos produtos = vProd − vDesc (sem frete), número sem zeros, saída e chave", () => {
    const { notas, invalidas } = normalizarNotasComissao(
      [
        // Frete de 1.450 na nota: fica fora (vNF 47.904,40; produtos 46.454,40).
        nfBruta({
          id: 1,
          nNF: "00000307",
          vProd: 46454.4,
          vNF: 47904.4,
          pedido: 9001,
          chave: "4326 0862",
        }),
        // Desconto de 540 abatido.
        nfBruta({
          id: 2,
          nNF: "00000380",
          dEmi: "01/09/2026",
          vProd: 9074.88,
          vDesc: 540,
          vNF: 8534.88,
        }),
        nfBruta({ id: 3, dCan: "05/08/2026" }),
        nfBruta({ id: 4, finNFe: "4" }),
        nfBruta({ id: 5, dEmi: "01/01/2027" }),
      ],
      PERIODO,
    );
    expect(invalidas).toBe(0);
    expect(notas.map((n) => [n.id, n.numero, n.produtos])).toEqual([
      [1, "307", 4_645_440],
      [2, "380", 853_488],
    ]);
    expect(notas[0]).toMatchObject({
      emissao: "2026-08-04",
      saida: "2026-08-04",
      pedido: 9001,
      chave: "43260862",
      razao: "MERCADO ALFA & CIA LTDA",
    });
  });

  it("desconto maior que os produtos é inválido, nunca negativo", () => {
    const r = normalizarNotasComissao([nfBruta({ vProd: 10, vDesc: 20, vNF: 0 })], PERIODO);
    expect(r.notas).toEqual([]);
    expect(r.invalidas).toBe(1);
  });

  it("pedido: vendedor, etapa e devolução (total ou parcial)", () => {
    const p = normalizarPedidosComissao([
      {
        cabecalho: { codigo_pedido: 1, etapa: "60" },
        informacoes_adicionais: { codVend: 77 },
        infoCadastro: { devolvido: "N", devolvido_parcial: "N" },
      },
      {
        cabecalho: { codigo_pedido: 2, etapa: "70" },
        informacoes_adicionais: { codVend: 0 },
        infoCadastro: { devolvido: "N", devolvido_parcial: "S" },
      },
      { lixo: true },
    ]);
    expect(p).toEqual([
      { id: 1, vendedor: 77, etapa: "60", devolvido: false },
      { id: 2, vendedor: null, etapa: "70", devolvido: true },
    ]);
  });

  it("títulos: situação, centavos e vínculo pela chave ou pedido + NF", () => {
    const t = normalizarTitulosComissao([
      {
        codigo_lancamento_omie: 1,
        data_vencimento: "02/11/2026",
        valor_documento: 47904.4,
        status_titulo: "RECEBIDO",
        chave_nfe: "4326",
        nCodPedido: 9001,
        numero_documento_fiscal: "00000307",
      },
      {
        codigo_lancamento_omie: 2,
        data_vencimento: "16/10/2026",
        valor_documento: "100.5",
        status_titulo: "A VENCER",
        chave_nfe: "",
        nCodPedido: 9002,
        numero_documento_fiscal: "00000380",
      },
      // Sem chave e sem pedido: não dá para ligar a uma NF.
      {
        codigo_lancamento_omie: 3,
        data_vencimento: "16/10/2026",
        valor_documento: 1,
        status_titulo: "ATRASADO",
      },
    ]);
    expect(t).toEqual([
      {
        id: 1,
        chave: "4326",
        pedido: 9001,
        nf: "307",
        vencimento: "2026-11-02",
        valor: 4_790_440,
        situacao: "recebido",
      },
      {
        id: 2,
        chave: "",
        pedido: 9002,
        nf: "380",
        vencimento: "2026-10-16",
        valor: 10_050,
        situacao: "aberto",
      },
    ]);
  });

  it("vendedores com nome decodificado e ordenados", () => {
    expect(
      normalizarVendedoresOmie([
        { codigo: 2, nome: "ZETA &amp; FILHOS" },
        { codigo: 1, nome: "Alfa" },
        { codigo: 0, nome: "inválido" },
      ]),
    ).toEqual([
      { codigo: 1, nome: "Alfa" },
      { codigo: 2, nome: "ZETA & FILHOS" },
    ]);
  });
});

describe("regra de pagamento", () => {
  it("dia 10 do mês seguinte ao vencimento, virando o ano", () => {
    expect(dataPagamentoComissao("2026-11-02")).toBe("2026-12-10");
    expect(dataPagamentoComissao("2026-09-25")).toBe("2026-10-10");
    expect(dataPagamentoComissao("2026-12-05")).toBe("2027-01-10");
    expect(dataPagamentoComissao("2026-12-31")).toBe("2027-01-10");
  });

  it("divide a comissão pelas parcelas sem perder nem criar centavo", () => {
    expect(repartirCentavos(5_000, [1, 1, 1])).toEqual([1667, 1666, 1667]);
    expect(repartirCentavos(10_000, [50_000, 30_000, 20_000])).toEqual([5_000, 3_000, 2_000]);
    expect(repartirCentavos(101, [0, 0])).toEqual([51, 50]);
    expect(repartirCentavos(1, [1, 1, 1, 1])).toEqual([0, 1, 0, 0]);
    expect(repartirCentavos(0, [3, 7])).toEqual([0, 0]);
    // Acima do limite seguro no produto intermediário.
    const p = repartirCentavos(9_007_199_254_740_991, [99_999_999_999, 1, 33_333_333_333]);
    expect(p.reduce((a, b) => a + BigInt(b), 0n)).toBe(9_007_199_254_740_991n);
  });

  it("período padrão: 1º dia de 5 meses atrás até hoje (São Paulo)", () => {
    expect(periodoPadraoComissoes(new Date("2026-12-09T15:00:00Z"))).toEqual({
      de: "2026-07-01",
      ate: "2026-12-09",
    });
    expect(periodoPadraoComissoes(new Date("2027-02-01T02:00:00Z"))).toEqual({
      de: "2026-08-01",
      ate: "2027-01-31",
    });
  });
});

// ------------------------------------------------------------------ montagem das linhas

const nota = (id: number, o: Partial<DadosOmieComissoes["notas"][number]> = {}) => ({
  id,
  numero: String(id),
  emissao: "2026-09-01",
  saida: "2026-09-01",
  cliente: 500 + id,
  documento: "11222333000181",
  razao: `Cliente ${id}`,
  chave: `CH${id}`,
  pedido: 9000 + id,
  produtos: 100_000,
  ...o,
});
const pedido = (
  id: number,
  vendedor: number | null,
  o: { etapa?: string; devolvido?: boolean } = {},
) => ({
  id: 9000 + id,
  vendedor,
  etapa: o.etapa ?? "60",
  devolvido: o.devolvido ?? false,
});
const titulo = (
  nf: number,
  vencimento: string,
  situacao: "recebido" | "aberto" | "cancelado",
  valor = 1,
) => ({
  id: nf * 1_000_000 + Number(vencimento.slice(2).replace(/-/g, "")),
  chave: `CH${nf}`,
  pedido: 9000 + nf,
  nf: String(nf),
  vencimento,
  valor,
  situacao,
});
const lanc = (omie_nf: number, o: Partial<LancamentoComissaoNf> = {}): LancamentoComissaoNf => ({
  omie_nf,
  numero_nf: String(omie_nf),
  data_carregamento: null,
  data_entrega: null,
  devolucao_centavos: null,
  recebimento_confirmado: false,
  comissao_paga_em: null,
  observacao: "",
  versao: 1,
  ...o,
});

const VEND_UM = 77,
  VEND_DOIS = 88,
  VEND_INTERNO = 99;
function dados(o: Partial<DadosOmieComissoes>): DadosOmieComissoes {
  return {
    periodo: PERIODO,
    geradoEm: "2026-12-09T12:00:00Z",
    notas: [],
    pedidos: [],
    titulos: [],
    vendedores: [
      { codigo: VEND_UM, nome: "VENDEDOR UM NO OMIE" },
      { codigo: VEND_DOIS, nome: "VENDEDOR DOIS" },
      { codigo: VEND_INTERNO, nome: "TELEVENDAS INTERNO" },
    ],
    avisos: [],
    ...o,
  };
}
const vinculos = [
  { omie_vendedor: VEND_UM, representante_id: R1, nome_omie: "VENDEDOR UM NO OMIE" },
  { omie_vendedor: VEND_DOIS, representante_id: R2, nome_omie: "VENDEDOR DOIS" },
];
const montar = (
  d: DadosOmieComissoes,
  lancamentos: LancamentoComissaoNf[] = [],
  hoje = "2026-12-10",
) => montarComissoesNf({ dados: d, representantes: reps, vinculos, lancamentos, hoje });

describe("montarComissoesNf", () => {
  it("só NF de vendedor vinculado; demais vão para os resumos", () => {
    const r = montar(
      dados({
        notas: [nota(1), nota(2), nota(3), nota(4), nota(5, { pedido: null })],
        pedidos: [
          pedido(1, VEND_UM),
          pedido(2, VEND_DOIS),
          pedido(3, VEND_INTERNO),
          pedido(4, null),
        ],
      }),
    );
    expect(r.linhas.map((l) => [l.nf, l.representante, l.comissaoBps])).toEqual([
      [1, "Rep Sintético Um", 500],
      [2, "Rep Sintético Dois", 350],
    ]);
    expect(r.vendedoresSemVinculo).toEqual([
      { codigo: VEND_INTERNO, nome: "TELEVENDAS INTERNO", notas: 1, produtos: 100_000 },
    ]);
    expect(r.semVendedor).toEqual({ notas: 1, produtos: 100_000 });
    expect(r.semPedido).toBe(1);
  });

  const PARCELADA = dados({
    notas: [nota(1, { emissao: "2026-09-01", produtos: 200_000 })],
    pedidos: [pedido(1, VEND_UM)],
    titulos: [
      titulo(1, "2026-12-15", "aberto", 25_000),
      titulo(1, "2026-10-01", "recebido", 50_000),
      titulo(1, "2026-11-16", "aberto", 25_000),
    ],
  });

  it("parcelada: cada parcela paga no dia 10 do mês seguinte ao SEU vencimento", () => {
    const l = montar(PARCELADA, [lanc(1, { data_entrega: "2026-09-05" })]).linhas[0];
    expect(l.prazo).toBe("30/76/105");
    expect(l.comissao).toBe(10_000);
    expect(
      l.parcelas.map((p) => [
        `${p.numero}/${p.de}`,
        p.vencimento,
        p.comissao,
        p.dataPagamento,
        p.recebimento,
        p.status,
      ]),
    ).toEqual([
      // Recebida: liberada sem esperar as outras parcelas.
      ["1/3", "2026-10-01", 5_000, "2026-11-10", "recebido", "a_pagar"],
      ["2/3", "2026-11-16", 2_500, "2026-12-10", "aberto", "retida"],
      ["3/3", "2026-12-15", 2_500, "2027-01-10", "aberto", "programada"],
    ]);
    expect(l.parcelas[1].pendencias).toEqual(["Parcela não recebida"]);
  });

  it("recebimento e pagamento lançados por parcela não mexem nas outras", () => {
    const l = montar(PARCELADA, [
      lanc(1, {
        data_entrega: "2026-09-05",
        parcelas: {
          "2026-10-01": { recebida: false, paga_em: "2026-11-10" },
          "2026-11-16": { recebida: true, paga_em: null },
        },
      }),
    ]).linhas[0];
    expect(l.parcelas.map((p) => [p.status, p.recebimento, p.pagaEm])).toEqual([
      ["paga", "recebido", "2026-11-10"],
      ["a_pagar", "confirmado", null],
      ["programada", "aberto", null],
    ]);
  });

  it("lançamento da NF inteira vale para todas as parcelas", () => {
    const l = montar(PARCELADA, [
      lanc(1, { recebimento_confirmado: true, comissao_paga_em: "2026-12-10" }),
    ]).linhas[0];
    expect(l.parcelas.map((p) => p.status)).toEqual(["paga", "paga", "paga"]);
    expect(l.parcelas.map((p) => p.recebimento)).toEqual(["recebido", "confirmado", "confirmado"]);
  });

  it("paga de vencimento que saiu do Omie segura o resto, para não pagar duas vezes", () => {
    const l = montar(PARCELADA, [
      lanc(1, {
        data_entrega: "2026-09-05",
        parcelas: { "2026-09-30": { recebida: true, paga_em: "2026-10-10" } },
      }),
    ]).linhas[0];
    expect(l.pagasSemParcela).toEqual(["2026-09-30"]);
    expect(l.parcelas[0].status).toBe("retida");
    expect(l.parcelas[0].pendencias[0]).toMatch(/vencimento 30\/09\/2026, que não existe mais/);
  });

  it("dois títulos no mesmo vencimento são uma parcela, recebida só com os dois", () => {
    const t1 = titulo(1, "2026-11-02", "recebido");
    const l = montar(
      dados({
        notas: [nota(1)],
        pedidos: [pedido(1, VEND_UM)],
        titulos: [t1, { ...t1, id: 2, situacao: "aberto" }],
      }),
    ).linhas[0];
    expect(l.parcelas).toHaveLength(1);
    expect(l.parcelas[0]).toMatchObject({ comissao: 5_000, recebimento: "aberto" });
  });

  it("programada antes do dia 10, mesmo com pendências", () => {
    const r = montar(
      dados({
        notas: [nota(1)],
        pedidos: [pedido(1, VEND_UM)],
        titulos: [titulo(1, "2026-12-30", "aberto")],
      }),
    );
    expect(r.linhas[0].parcelas).toMatchObject([
      {
        dataPagamento: "2027-01-10",
        status: "programada",
        pendencias: ["Entrega não confirmada", "Parcela não recebida"],
      },
    ]);
  });

  it("a pagar quando chegou o dia 10 e entrega + recebimento estão concluídos", () => {
    const r = montar(
      dados({
        notas: [nota(1)],
        pedidos: [pedido(1, VEND_UM)],
        titulos: [titulo(1, "2026-11-02", "recebido")],
      }),
      [lanc(1, { data_carregamento: "2026-09-02", data_entrega: "2026-09-05" })],
    );
    expect(r.linhas[0]).toMatchObject({
      parcelas: [{ status: "a_pagar", pendencias: [] }],
      carregamento: "2026-09-02",
      carregamentoFonte: "painel",
      entrega: { data: "2026-09-05", status: "concluida" },
    });
  });

  it("retida no dia 10 sem entrega ou sem recebimento; etapa 70 do Omie = em entrega", () => {
    const r = montar(
      dados({
        notas: [nota(1), nota(2)],
        pedidos: [pedido(1, VEND_UM, { etapa: "70" }), pedido(2, VEND_UM)],
        titulos: [titulo(1, "2026-11-02", "recebido"), titulo(2, "2026-11-02", "aberto")],
      }),
      [lanc(2, { data_entrega: "2026-09-10" })],
    );
    expect(r.linhas[0]).toMatchObject({
      entrega: { status: "em_entrega" },
      parcelas: [{ status: "retida", pendencias: ["Entrega não confirmada"] }],
      carregamentoFonte: "nf",
    });
    expect(r.linhas[1].parcelas).toMatchObject([
      { status: "retida", pendencias: ["Parcela não recebida"] },
    ]);
  });

  it("títulos todos cancelados no Omie pedem confirmação; confirmada no painel libera", () => {
    const d = dados({
      notas: [nota(1)],
      pedidos: [pedido(1, VEND_UM)],
      titulos: [titulo(1, "2026-11-02", "cancelado")],
    });
    const sem = montar(d, [lanc(1, { data_entrega: "2026-09-05" })]).linhas[0].parcelas[0];
    expect(sem.recebimento).toBe("cancelado_omie");
    expect(sem.vencimento).toBe("2026-11-02");
    expect(sem.status).toBe("retida");
    expect(sem.pendencias).toEqual(["Título cancelado no Omie: confirme o recebimento"]);
    const com = montar(d, [lanc(1, { data_entrega: "2026-09-05", recebimento_confirmado: true })])
      .linhas[0].parcelas[0];
    expect(com.recebimento).toBe("confirmado");
    expect(com.status).toBe("a_pagar");
  });

  it("título cancelado ao lado de válido: vale só o válido", () => {
    const r = montar(
      dados({
        notas: [nota(1)],
        pedidos: [pedido(1, VEND_UM)],
        titulos: [titulo(1, "2026-10-01", "cancelado"), titulo(1, "2026-12-20", "recebido")],
      }),
    );
    expect(r.linhas[0].parcelas).toMatchObject([
      { vencimento: "2026-12-20", recebimento: "recebido", comissao: 5_000 },
    ]);
  });

  it("sem título: sem vencimento nem data de pagamento", () => {
    const l = montar(dados({ notas: [nota(1)], pedidos: [pedido(1, VEND_UM)] })).linhas[0];
    expect(l.prazo).toBe("");
    expect(l.parcelas).toMatchObject([
      { status: "sem_vencimento", vencimento: null, dataPagamento: null, comissao: 5_000 },
    ]);
    expect(l.parcelas[0].pendencias).toContain("Sem título a receber no Omie");
  });

  it("devolução: marcada no Omie retém até informar o valor; valor abate a base", () => {
    const d = dados({
      notas: [nota(1, { produtos: 200_000 })],
      pedidos: [pedido(1, VEND_UM, { devolvido: true })],
      titulos: [titulo(1, "2026-11-02", "recebido")],
    });
    const semValor = montar(d, [lanc(1, { data_entrega: "2026-09-05" })]).linhas[0];
    expect(semValor.parcelas[0].status).toBe("retida");
    expect(semValor.parcelas[0].pendencias).toEqual([
      "Devolução no Omie: informe o valor devolvido",
    ]);
    expect(semValor.comissao).toBe(10_000);
    const comValor = montar(d, [
      lanc(1, { data_entrega: "2026-09-05", devolucao_centavos: 50_000 }),
    ]).linhas[0];
    expect(comValor).toMatchObject({
      base: 150_000,
      comissao: 7_500,
      parcelas: [{ status: "a_pagar", comissao: 7_500 }],
    });
  });

  it("comissão paga no painel vence qualquer outro status", () => {
    const l = montar(dados({ notas: [nota(1)], pedidos: [pedido(1, VEND_UM)] }), [
      lanc(1, { comissao_paga_em: "2026-10-10" }),
    ]).linhas[0];
    expect(l.parcelas[0].status).toBe("paga");
  });

  it("comissão arredondada meio centavo para cima, em centavos inteiros", () => {
    const l = montar(
      dados({ notas: [nota(1, { produtos: 491_740 })], pedidos: [pedido(1, VEND_DOIS)] }),
    ).linhas[0];
    // 4.917,40 × 3,5% = 172,109 → 172,11
    expect(l.comissao).toBe(17_211);
  });

  it("vínculo para representante inexistente é ignorado", () => {
    const r = montarComissoesNf({
      dados: dados({ notas: [nota(1)], pedidos: [pedido(1, VEND_UM)] }),
      representantes: reps,
      vinculos: [{ omie_vendedor: VEND_UM, representante_id: "x", nome_omie: "" }],
      lancamentos: [],
      hoje: "2026-12-09",
    });
    expect(r.linhas).toEqual([]);
    expect(r.vendedoresSemVinculo[0].codigo).toBe(VEND_UM);
  });
});

describe("filtros, totais, agenda e CSV", () => {
  const r = montar(
    dados({
      notas: [nota(1, { razao: "Mercado Ação" }), nota(2, { produtos: 50_000 }), nota(3)],
      pedidos: [pedido(1, VEND_UM), pedido(2, VEND_DOIS), pedido(3, VEND_UM)],
      titulos: [
        titulo(1, "2026-11-02", "recebido"),
        titulo(2, "2026-12-30", "aberto"),
        titulo(3, "2026-12-30", "aberto"),
      ],
    }),
    [lanc(1, { data_entrega: "2026-09-05" })],
  );

  it("filtra por representante, status e busca sem acento/NF", () => {
    expect(filtrarComissoesNf(r.linhas, { representanteId: R2 }).map((l) => l.nf)).toEqual([2]);
    expect(filtrarComissoesNf(r.linhas, { status: "a_pagar" }).map((l) => l.nf)).toEqual([1]);
    expect(filtrarComissoesNf(r.linhas, { busca: "acao" }).map((l) => l.nf)).toEqual([1]);
    expect(filtrarComissoesNf(r.linhas, { busca: "3" }).map((l) => l.nf)).toEqual([3]);
  });

  it("filtra por vencimento (qualquer parcela no intervalo) e por data de pagamento", () => {
    expect(
      filtrarComissoesNf(r.linhas, { vencimentoDe: "2026-12-01", vencimentoAte: "2026-12-31" }).map(
        (l) => l.nf,
      ),
    ).toEqual([2, 3]);
    expect(filtrarComissoesNf(r.linhas, { vencimentoAte: "2026-11-30" }).map((l) => l.nf)).toEqual([
      1,
    ]);
    expect(filtrarComissoesNf(r.linhas, { vencimentoDe: "2027-01-01" })).toEqual([]);
    expect(datasPagamento(r.linhas)).toEqual(["2026-12-10", "2027-01-10"]);
    expect(filtrarComissoesNf(r.linhas, { pagamento: "2027-01-10" }).map((l) => l.nf)).toEqual([
      2, 3,
    ]);
  });

  it("NF parcelada: o filtro traz só as parcelas daquela data e o total é o que se paga nela", () => {
    const { linhas } = montar(
      dados({
        notas: [nota(1), nota(2)],
        pedidos: [pedido(1, VEND_UM), pedido(2, VEND_UM)],
        titulos: [
          titulo(1, "2026-10-15", "recebido"),
          titulo(1, "2026-11-15", "aberto"),
          titulo(2, "2026-11-20", "aberto"),
        ],
      }),
      [lanc(1, { parcelas: { "2026-10-15": { recebida: false, paga_em: "2026-11-12" } } })],
    );
    const dez = filtrarComissoesNf(linhas, { pagamento: "2026-12-10" });
    expect(dez.map((l) => [l.nf, l.parcelas.map((p) => p.numero)])).toEqual([
      [1, [2]],
      [2, [1]],
    ]);
    expect(totaisComissoesNf(dez)).toMatchObject({ notas: 2, comissao: 7_500 });
    expect(agendaPagamentos(dez)).toEqual([
      { data: "2026-12-10", comissao: 7_500, parcelas: 2, liberadas: 0 },
    ]);
    // Paga: aparece pela data em que foi paga, não pelo dia 10 previsto.
    expect(filtrarComissoesNf(linhas, { pagamento: "2026-11-12" })[0].parcelas).toHaveLength(1);
    expect(filtrarComissoesNf(linhas, { pagamento: "2026-11-10" })).toEqual([]);
    expect(
      filtrarComissoesNf(linhas, { vencimentoDe: "2026-10-01", vencimentoAte: "2026-10-31" }),
    ).toHaveLength(1);
    // A linha original não muda.
    expect(linhas[0].parcelas).toHaveLength(2);

    const csv = csvComissoesNf(linhas).split("\r\n");
    expect(csv).toHaveLength(5);
    expect(csv[1]).toContain(
      '"1000,00";"44/75";"1 de 2";"15/10/2026";"Não";"5%";"25,00";"12/11/2026";"Paga"',
    );
    expect(csv[2]).toContain(
      '"Cliente 1";"";"44/75";"2 de 2";"15/11/2026";"";"5%";"25,00";"10/12/2026";"Retida"',
    );
    expect(csv[4]).toContain('"2000,00"');
    expect(csv[4]).toContain('"100,00"');
    for (const l of csv) expect(l.split('";"')).toHaveLength(18);
  });

  it("totais por status e agenda dos próximos dias 10", () => {
    const t = totaisComissoesNf(r.linhas);
    expect(t).toMatchObject({ notas: 3, produtos: 250_000, comissao: 11_750 });
    expect(t.porStatus).toMatchObject({ a_pagar: 5_000, programada: 6_750 });
    expect(agendaPagamentos(r.linhas)).toEqual([
      { data: "2026-12-10", comissao: 5_000, parcelas: 1, liberadas: 5_000 },
      { data: "2027-01-10", comissao: 6_750, parcelas: 2, liberadas: 0 },
    ]);
  });

  it("CSV com as colunas da planilha, ';', BOM e proteção contra fórmulas", () => {
    const linhas = [{ ...r.linhas[0], cliente: "=HYPERLINK(1)" }];
    const csv = csvComissoesNf(linhas);
    expect(csv.startsWith("﻿")).toBe(true);
    const [cab, l1, total] = csv.slice(1).split("\r\n");
    expect(cab).toBe(
      '"Representante";"Data Faturamento";"Data Carregamento";"Nº NF";"Cliente";"Valor TT Produtos (R$)";"Prazo";"Parcela";"Data/Vencimento";"Devolução (R$)";"% Comissão";"Comissão (R$)";"Data Pgto Comissão";"Status Comissão";"Data Entrega";"Status Entrega";"Recebimento";"Pendências"',
    );
    expect(l1).toContain('"\'=HYPERLINK(1)"');
    expect(l1).toContain('"01/09/2026";"01/09/2026";"1"');
    expect(l1).toContain(
      '"1000,00";"62";"1 de 1";"02/11/2026";"Não";"5%";"50,00";"10/12/2026";"A pagar";"05/09/2026";"Concluída"',
    );
    expect(total).toContain('"Total"');
  });
});

describe("lancamentoComissaoNfSchema", () => {
  const ok = {
    omie_nf: 1,
    numero_nf: "307",
    versao: 0,
    data_carregamento: "2026-08-04",
    data_entrega: "2026-08-07",
    devolucao_centavos: null,
    recebimento_confirmado: false,
    comissao_paga_em: "",
    observacao: "",
  };
  it("aceita datas vazias como null e recusa entrega antes do carregamento", () => {
    expect(lancamentoComissaoNfSchema.parse(ok).comissao_paga_em).toBeNull();
    expect(
      lancamentoComissaoNfSchema.safeParse({ ...ok, data_entrega: "2026-08-01" }).success,
    ).toBe(false);
    expect(lancamentoComissaoNfSchema.safeParse({ ...ok, devolucao_centavos: -1 }).success).toBe(
      false,
    );
    expect(lancamentoComissaoNfSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });
  it("parcelas: opcionais, por vencimento, com datas válidas", () => {
    expect(lancamentoComissaoNfSchema.parse(ok)).not.toHaveProperty("parcelas");
    const com = (parcelas: unknown) => lancamentoComissaoNfSchema.safeParse({ ...ok, parcelas });
    expect(com({ "2026-10-01": { recebida: true, paga_em: "" } }).data?.parcelas).toEqual({
      "2026-10-01": { recebida: true, paga_em: null },
    });
    expect(com({ "01/10/2026": { recebida: true, paga_em: null } }).success).toBe(false);
    expect(com({ "2026-13-01": { recebida: true, paga_em: null } }).success).toBe(false);
    expect(com({ "2026-10-01": { recebida: true, paga_em: null, x: 1 } }).success).toBe(false);
  });
});
