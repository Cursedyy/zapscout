import { describe, expect, it } from "vitest";
import { CATALOGO, itemDeProduto, novoPedido, type PedidoSalvo } from "./mimo-pedido";
import {
  correspondeBuscaEntrega,
  pedidosAindaNaoFaturados,
  entregaDoPedido,
  filtroRastreamentoSchema,
  statusEntrega,
} from "./mimo-rastreamento";

function pedido(): PedidoSalvo {
  const documento = {
    ...novoPedido(),
    cliente: "Mercado Sintético",
    status: "enviado" as const,
    itens: [itemDeProduto(CATALOGO[0], 1)],
    cotacaoId: "frete-1",
    cotacoes: [
      {
        id: "frete-1",
        modalidade: "Expresso",
        prazo: "3 dias úteis",
        modo: "remessa" as const,
        valor: 1234,
        valoresVolumes: {},
        assinatura: "assinatura",
        registradaEm: "2026-11-20T12:00:00.000Z",
        oficial: true as const,
        provedor: "frenet" as const,
        transportadora: "Transportadora Sintética",
        servicoCodigo: "EXP-42",
      },
    ],
  };
  return {
    id: "p1",
    numero: 42,
    versao: 1,
    empresa_id: "e1",
    lead_id: "l1",
    documento,
    pix: null,
    recebimentos: [],
    created_at: "2026-11-20T12:00:00Z",
    updated_at: "2026-11-24T12:00:00Z",
    total: 100,
    produtos: 100,
    frete: 0,
    status: "enviado",
  };
}

describe("domínio do rastreamento MiMo", () => {
  it("deriva somente os campos canônicos da cotação selecionada", () => {
    expect(entregaDoPedido(pedido())).toMatchObject({
      numero: 42,
      cliente: "Mercado Sintético",
      status: "enviado",
      transportadora: "Transportadora Sintética",
      codigoServico: "EXP-42",
      prazo: "3 dias úteis",
    });
    expect(
      entregaDoPedido({
        ...pedido(),
        status: "confirmado",
        documento: { ...pedido().documento, status: "confirmado" },
      }),
    ).toBeNull();
  });

  it.each(["42", "mercado", "exp-42"])("busca por pedido, cliente ou código: %s", (busca) => {
    expect(correspondeBuscaEntrega(entregaDoPedido(pedido())!, busca)).toBe(true);
  });

  it.each(["37839069000113", "37.839.069/0001-13", "839069", "maxisul"])(
    "busca pelo CNPJ (com ou sem pontuação) e pela razão social: %s",
    (busca) => {
      const faturamento = { cnpj: "37.839.069/0001-13", razaoSocial: "MAXISUL COMERCIO LTDA" };
      expect(correspondeBuscaEntrega(entregaDoPedido(pedido())!, busca, faturamento)).toBe(true);
    },
  );

  it("não casa CNPJ por poucos dígitos nem expõe o CNPJ na entrega", () => {
    const faturamento = { cnpj: "37.839.069/0001-13", razaoSocial: "" };
    expect(correspondeBuscaEntrega(entregaDoPedido(pedido())!, "0001", faturamento)).toBe(false);
    expect(correspondeBuscaEntrega(entregaDoPedido(pedido())!, "11111111000111", faturamento)).toBe(
      false,
    );
    expect(JSON.stringify(entregaDoPedido(pedido()))).not.toMatch(/cnpj|razaoSocial/i);
  });

  it("não chama código de serviço de código de rastreio nem inventa estado", () => {
    expect(statusEntrega("faturado")).toBe("Preparando envio");
    expect(statusEntrega("enviado")).toBe("Enviado");
    expect(statusEntrega("entregue")).toBe("Entregue");
    expect(statusEntrega("confirmado")).toBeNull();
  });

  it("valida período e limites", () => {
    expect(
      filtroRastreamentoSchema.safeParse({ inicio: "2026-11-24", fim: "2026-11-01" }).success,
    ).toBe(false);
    expect(filtroRastreamentoSchema.safeParse({ busca: "x".repeat(101) }).success).toBe(false);
  });
});

describe("aviso de pedido ainda não faturado", () => {
  const comStatus = (status: "confirmado" | "aguardando_pagamento" | "enviado", numero: number) => {
    const base = pedido();
    return {
      ...base,
      id: `p${numero}`,
      numero,
      status,
      documento: {
        ...base.documento,
        status,
        cliente: "Pousada e Restaurante Lima",
        faturamento: {
          ...base.documento.faturamento,
          cnpj: "69325569000123",
          razaoSocial: "Izabela Maria de Lima",
        },
      },
    } as PedidoSalvo;
  };

  it("avisa pedidos confirmados ou aguardando pagamento que batem com a busca", () => {
    const pedidos = [
      comStatus("confirmado", 23),
      comStatus("aguardando_pagamento", 24),
      comStatus("enviado", 25),
    ];
    expect(pedidosAindaNaoFaturados(pedidos, "69.325.569/0001-23")).toEqual([
      { numero: 24, cliente: "Pousada e Restaurante Lima", status: "aguardando_pagamento" },
      { numero: 23, cliente: "Pousada e Restaurante Lima", status: "confirmado" },
    ]);
    expect(pedidosAindaNaoFaturados(pedidos, "izabela")).toHaveLength(2);
  });

  it("não avisa sem busca nem quando nada bate", () => {
    expect(pedidosAindaNaoFaturados([comStatus("confirmado", 23)], "")).toEqual([]);
    expect(pedidosAindaNaoFaturados([comStatus("confirmado", 23)], "11111111000111")).toEqual([]);
  });
});
