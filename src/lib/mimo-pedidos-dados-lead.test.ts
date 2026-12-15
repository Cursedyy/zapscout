import { describe, expect, it } from "vitest";
import { novoPedidoComercial } from "@/lib/mimo-pedido";
import { dadosFaltandoParaPedido, mensagemPedirDadosPedido } from "@/lib/mimo-pedidos-dados-lead";

describe("mensagem pedindo os dados do pedido ao lead", () => {
  it("pedido vazio pede tudo", () => {
    const m = mensagemPedirDadosPedido({ ...novoPedidoComercial(), cliente: "Empório Sol" });
    expect(m.startsWith("Olá, Empório Sol!")).toBe(true);
    for (const t of [
      "Razão social",
      "CNPJ",
      "Inscrição estadual",
      "E-mail",
      "Telefone do financeiro",
      "CEP",
      "Forma de pagamento",
      "SUFRAMA",
    ])
      expect(m).toContain(t);
  });
  it("só pede o que falta", () => {
    const p = novoPedidoComercial();
    const f = dadosFaltandoParaPedido({
      ...p,
      faturamento: { ...p.faturamento, razaoSocial: "X Ltda", cnpj: "123" },
      destinoCep: "01001000",
      endereco: "Rua A, 1",
    });
    expect(f.join()).not.toMatch(/Razão social|CNPJ|CEP/);
    expect(f.join()).toMatch(/Inscrição estadual/);
  });
});
