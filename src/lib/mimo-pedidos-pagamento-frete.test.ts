import { describe, expect, it } from "vitest";
import { novoPedido, type ItemPedido, type Pedido, type Recebimento } from "./mimo-pedido";
import {
  abaDoPedido,
  hojeSaoPaulo,
  situacaoFrete,
  situacaoPagamento,
  totalRecebido,
} from "./mimo-pedidos-pagamento-frete";

const item: ItemPedido = {
  id: "i1",
  codigo: "M001",
  nome: "Produto sintético",
  unidade: "Unidade",
  tipo: "misturinha",
  quantidade: 10,
  precoOriginal: 1000,
  precoNegociado: 1000,
  desconto: { modo: "percentual", valor: 0 },
  brinde: false,
  custoInterno: null,
  pesoG: 300,
};
const recebeu = (valor: number): Recebimento => ({
  valor,
  usuarioId: "u1",
  confirmadoEm: "2026-11-20T12:00:00Z",
});
function pedido(
  doc: Partial<Pedido> = {},
  extra: {
    total?: number;
    frete?: number;
    status?: Pedido["status"];
    recebimentos?: Recebimento[];
  } = {},
) {
  const base = novoPedido();
  return {
    total: extra.total ?? 10000,
    frete: extra.frete ?? 0,
    status: extra.status ?? ("confirmado" as const),
    recebimentos: extra.recebimentos ?? [],
    documento: { ...base, itens: [item], ...doc },
  };
}
const boleto = (faturadoEm: string | null, diasBoleto = ["14", "28"]) => ({
  pagamento: { ...novoPedido().pagamento, forma: "boleto" as const, diasBoleto, faturadoEm },
});
const cartao = { pagamento: { ...novoPedido().pagamento, forma: "cartao" as const, parcelas: 3 } };
const HOJE = "2026-12-08";

describe("aba do Painel de pedidos", () => {
  it.each([
    ["rascunho", {}, "confirmar"],
    ["aguardando_pagamento", {}, "confirmar"],
    ["confirmado", {}, "faturar"],
    ["cancelado", {}, "cancelados"],
    ["faturado", {}, "baixa"],
    ["entregue", boleto("2026-11-01"), "baixa"],
    ["entregue", boleto("2026-12-01"), "em_dia"],
    ["enviado", cartao, "em_dia"],
  ] as const)("%s %j fica em %s", (status, doc, aba) => {
    expect(abaDoPedido(pedido(doc, { status }), HOJE)).toBe(aba);
  });
  it("faturado e pago fica em dia; pago em parte pede conferência", () => {
    const com = (valor: number) =>
      abaDoPedido(pedido({}, { status: "faturado", recebimentos: [recebeu(valor)] }), HOJE);
    expect(com(10000)).toBe("em_dia");
    expect(com(4000)).toBe("baixa");
  });
});

describe("situação de pagamento do pedido", () => {
  it("soma só recebimentos válidos, em centavos inteiros", () => {
    expect(totalRecebido([recebeu(1500), null, recebeu(2500)])).toBe(4000);
    expect(totalRecebido([recebeu(-5), recebeu(0.5)])).toBe(0);
    expect(totalRecebido(undefined)).toBe(0);
  });
  it("Pago quando os recebimentos cobrem o total", () => {
    const s = situacaoPagamento(pedido({}, { recebimentos: [recebeu(4000), recebeu(6000)] }), HOJE);
    expect(s).toMatchObject({ codigo: "pago", rotulo: "Pago", tom: "ativo", falta: 0 });
  });
  it("Pago em parte mostra recebido e o que falta", () => {
    const s = situacaoPagamento(pedido(boleto(null), { recebimentos: [recebeu(2500)] }), HOJE);
    expect(s).toMatchObject({ codigo: "parcial", rotulo: "Pago em parte", falta: 7500 });
    expect(s?.detalhe).toContain("falta");
  });
  it("Pix sem recebimento é Não pago", () => {
    expect(situacaoPagamento(pedido(), HOJE)).toMatchObject({
      codigo: "nao_pago",
      rotulo: "Não pago",
      tom: "atencao",
    });
  });
  it("cartão sem recebimento não afirma inadimplência", () => {
    expect(situacaoPagamento(pedido(cartao), HOJE)).toMatchObject({
      codigo: "cartao_sem_baixa",
      rotulo: "Cartão · sem baixa no painel",
      tom: "neutro",
    });
  });
  it("boleto: a vencer antes do faturamento e até o último vencimento; depois, sem baixa", () => {
    expect(situacaoPagamento(pedido(boleto(null)), HOJE)).toMatchObject({
      codigo: "boleto_a_vencer",
      rotulo: "Boleto · a vencer",
    });
    const aVencer = situacaoPagamento(pedido(boleto("2026-12-01")), HOJE);
    expect(aVencer).toMatchObject({ codigo: "boleto_a_vencer" });
    expect(aVencer?.detalhe).toContain("15/12/2026");
    const noDia = situacaoPagamento(pedido(boleto("2026-11-10")), HOJE);
    expect(noDia).toMatchObject({ codigo: "boleto_a_vencer" });
    expect(noDia?.detalhe).toContain("08/12/2026");
    const vencido = situacaoPagamento(pedido(boleto("2026-11-01")), HOJE);
    expect(vencido).toMatchObject({
      codigo: "boleto_sem_baixa",
      rotulo: "Boleto · sem baixa no painel",
      tom: "atencao",
    });
    expect(vencido?.detalhe).toContain("29/11/2026");
  });
  it("sem valor a cobrar e cancelado sem recebimento", () => {
    expect(situacaoPagamento(pedido({}, { total: 0 }), HOJE)).toMatchObject({
      codigo: "sem_cobranca",
    });
    expect(situacaoPagamento(pedido({}, { status: "cancelado" }), HOJE)).toBeNull();
    expect(
      situacaoPagamento(pedido({}, { status: "cancelado", recebimentos: [recebeu(10000)] }), HOJE),
    ).toMatchObject({ codigo: "pago" });
  });
  it("aceita pedido sem a lista de recebimentos", () => {
    const { recebimentos: _, ...sem } = pedido();
    void _;
    expect(situacaoPagamento(sem, HOJE)).toMatchObject({ codigo: "nao_pago", recebido: 0 });
  });
  it("hoje em São Paulo", () => {
    expect(hojeSaoPaulo(new Date("2026-12-09T01:30:00Z"))).toBe("2026-12-08");
  });
});

describe("situação do frete do pedido", () => {
  const cliente = { fretePagador: "cliente" as const };
  it("a definir, envio separado e MiMo (CIF)", () => {
    expect(situacaoFrete(pedido(), 0)).toMatchObject({
      codigo: "a_definir",
      rotulo: "Frete a definir",
    });
    expect(situacaoFrete(pedido({ itens: [] }), 0).codigo).toBe("a_definir");
    const separado = { ...item, brinde: true, codigo: "" };
    expect(situacaoFrete(pedido({ itens: [separado] }), 0)).toMatchObject({
      codigo: "sem_remessa",
      rotulo: "Sem frete (envio separado)",
    });
    expect(situacaoFrete(pedido({ fretePagador: "mimo" }, { frete: 3000 }), 0)).toMatchObject({
      codigo: "mimo",
      rotulo: "Frete por conta da MiMo (CIF)",
      pendencia: false,
      detalhe: "",
    });
  });
  it("cliente sem cotação válida", () => {
    expect(situacaoFrete(pedido(cliente), 0).rotulo).toBe("Frete do cliente · sem cotação");
  });
  it("cliente no Pix: junto do total, pago quando o pedido está pago", () => {
    expect(situacaoFrete(pedido(cliente, { frete: 3000 }), 0)).toMatchObject({
      codigo: "cliente_no_pix",
      rotulo: "Frete do cliente · junto no Pix (não pago)",
    });
    expect(
      situacaoFrete(pedido(cliente, { frete: 3000, recebimentos: [recebeu(10000)] }), 0),
    ).toMatchObject({ codigo: "cliente_pago", rotulo: "Frete do cliente · pago", tom: "ativo" });
  });
  it("cliente nas parcelas do boleto ou do cartão", () => {
    expect(situacaoFrete(pedido({ ...cliente, ...boleto(null) }, { frete: 3000 }), 0).rotulo).toBe(
      "Frete do cliente · nas parcelas do boleto",
    );
    expect(situacaoFrete(pedido({ ...cliente, ...cartao }, { frete: 3000 }), 0).rotulo).toBe(
      "Frete do cliente · nas parcelas do cartão",
    );
  });
  it("frete antecipado: confirmado por recebimento ou comprovante; senão, pendência visível", () => {
    const doc = { ...cliente, ...boleto(null), fretePagoAntecipado: true };
    expect(situacaoFrete(pedido(doc, { frete: 3000 }), 0)).toMatchObject({
      codigo: "cliente_antecipado_sem_comprovante",
      rotulo: "Frete antecipado sem comprovante",
      pendencia: true,
      tom: "atencao",
    });
    expect(situacaoFrete(pedido(doc, { frete: 3000 }), 1)).toMatchObject({
      codigo: "cliente_antecipado",
      rotulo: "Frete pago antecipado (Pix)",
      pendencia: false,
    });
    expect(
      situacaoFrete(pedido(doc, { frete: 3000, recebimentos: [recebeu(3000)] }), 0),
    ).toMatchObject({ codigo: "cliente_antecipado", tom: "ativo" });
    expect(
      situacaoFrete(pedido(doc, { frete: 3000, recebimentos: [recebeu(2999)] }), 0).pendencia,
    ).toBe(true);
  });
  it("sem saber dos comprovantes, não acusa pendência", () => {
    const doc = { ...cliente, ...cartao, fretePagoAntecipado: true };
    expect(situacaoFrete(pedido(doc, { frete: 3000 }), null)).toMatchObject({
      codigo: "cliente_antecipado_declarado",
      rotulo: "Frete antecipado (Pix) declarado",
      pendencia: false,
    });
  });
});
