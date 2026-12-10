import { describe, expect, it } from "vitest";
import {
  configInicialAgente,
  perguntaEntregaPedidoAgente,
  respostaDeterministicaAgente,
  respostaEntregaPedidoAgente,
  type MensagemAgente,
} from "./mimo-agente";
import { PERGUNTA_UF_REVENDA_AGENTE } from "./mimo-agente-opcoes";

const u = (content: string): MensagemAgente => ({ role: "user", content });
const a = (content: string): MensagemAgente => ({ role: "assistant", content });
const c = configInicialAgente;

describe("pago o mínimo e vocês entregam? (conversa real de 10/12/2026)", () => {
  it.each([
    "A gente paga os 1000 e você s trazem a mercadoria",
    "eu pago o minimo e vcs mandam os produtos?",
    "vocês entregam a mercadoria?",
    "depois de pagar vocês enviam o pedido?",
    "Pagando os mil vocês levam até aqui?",
  ])("reconhece: %s", (texto) => expect(perguntaEntregaPedidoAgente(texto)).toBe(true));

  it.each([
    "paguei e o pedido ainda não chegou",
    "vocês enviam o catálogo?",
    "mandei o pedido ontem",
    "meu pedido está atrasado, vocês enviaram?",
    "qual o prazo de entrega?",
  ])("não confunde: %s", (texto) => expect(perguntaEntregaPedidoAgente(texto)).toBe(false));

  it("fora de SC: mínimo do estado e frete do cliente", () => {
    const msgs = [
      a(PERGUNTA_UF_REVENDA_AGENTE),
      u("Rio de janeiro"),
      u("A gente paga os 1000 e você s trazem a mercadoria"),
    ];
    expect(respostaEntregaPedidoAgente(c, msgs, msgs.at(-1)!.content)).toBe(
      "Isso mesmo! Você faz o pedido a partir de R$ 1.000,00 e a MiMo envia a mercadoria até você. O frete fica por conta do cliente.",
    );
  });

  it("em SC: R$ 800,00 e frete por nossa conta", () => {
    const msgs = [
      a(PERGUNTA_UF_REVENDA_AGENTE),
      u("Santa Catarina"),
      u("pago o mínimo e vocês trazem a mercadoria?"),
    ];
    expect(respostaEntregaPedidoAgente(c, msgs, msgs.at(-1)!.content)).toBe(
      "Isso mesmo! Você faz o pedido a partir de R$ 800,00 e a MiMo envia a mercadoria até você. Em Santa Catarina, o frete é por nossa conta.",
    );
  });

  it("sem estado: confirma e diz que depende do estado", () => {
    const r = respostaEntregaPedidoAgente(
      c,
      [u("vocês entregam a mercadoria?")],
      "vocês entregam a mercadoria?",
    );
    expect(r).toBe(
      "Isso mesmo! A MiMo envia a mercadoria até você. O pedido mínimo e o frete dependem do seu estado.",
    );
  });

  it("no meio da triagem o agente responde e segue, sem encaminhar", () => {
    const msgs = [
      u("Quero revender"),
      a(PERGUNTA_UF_REVENDA_AGENTE),
      u("Rio de janeiro"),
      a("Nosso pedido mínimo para revender é de R$ 1.000,00. Você concorda com esse valor?"),
      u("A gente paga os 1000 e vocês trazem a mercadoria?"),
    ];
    const r = respostaDeterministicaAgente(c, msgs, {});
    expect(r?.encaminhar).toBe(false);
    expect(r?.resposta).toContain(
      "Isso mesmo! Você faz o pedido a partir de R$ 1.000,00 e a MiMo envia a mercadoria até você.",
    );
  });
});

it("sem estado, no começo da triagem: responde e o agente pergunta o estado em seguida", () => {
  const msgs = [
    u("Quero revender"),
    a("O que melhor descreve você?"),
    u("Quero revender, vocês entregam a mercadoria?"),
  ];
  const r = respostaDeterministicaAgente(c, msgs, {});
  expect(r?.encaminhar).toBe(false);
  expect(r?.resposta).toContain("Isso mesmo! A MiMo envia a mercadoria até você.");
});
