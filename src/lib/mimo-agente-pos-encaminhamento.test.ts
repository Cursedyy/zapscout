import { describe, expect, it } from "vitest";
import { configInicialAgente as c, type MensagemAgente } from "./mimo-agente";
import { respostaPosEncaminhamentoAgente } from "./mimo-agente-pos-encaminhamento";
import { RESPOSTA_PRAZO_ENTREGA_AGENTE } from "./mimo-agente-respostas-aprovadas";

const u = (content: string): MensagemAgente => ({ role: "user", content });
const a = (content: string): MensagemAgente => ({ role: "assistant", content });
// The real conversation of 10/12/2026, up to the handoff.
const encaminhada: MensagemAgente[] = [
  u("Olá! Quero revender as barrinhas MiMo."),
  a("Olá! Aqui é o atendimento da MiMo. Como você se chama?"),
  u("Valeria"),
  a("O que melhor descreve você?"),
  u("Quero revender"),
  a("Em qual estado você pretende revender?"),
  u("Rio de janeiro"),
  a("Nosso pedido mínimo para revender é de R$ 1.000,00. Você concorda com esse valor?"),
  u("Sim, concordo"),
  a("Qual é o seu ramo de atuação?"),
  u("Revendo por conta própria"),
  a("Vou encaminhar sua conversa à equipe da MiMo para continuar o atendimento."),
];
const responder = (...msgs: MensagemAgente[]) =>
  respostaPosEncaminhamentoAgente(c, [...encaminhada, ...msgs], "resumo atual");

describe("depois do encaminhamento, só respostas fixas", () => {
  it("a pergunta real é respondida e a conversa continua com a equipe", () => {
    expect(responder(u("A gente paga os 1000 e você s trazem a mercadoria"))).toEqual({
      resposta:
        "Isso mesmo! Você faz o pedido a partir de R$ 1.000,00 e a MiMo envia a mercadoria até você. O frete fica por conta do cliente.",
      dados: {},
      estado: "humano",
      encaminhar: false,
      motivo: "",
      resumo: "resumo atual",
      modo: "pos_encaminhamento",
    });
  });

  it("outras respostas aprovadas também", () => {
    expect(responder(u("qual o prazo de entrega?"))?.resposta).toBe(RESPOSTA_PRAZO_ENTREGA_AGENTE);
  });

  it.each([
    "ok, obrigada",
    "Quando vocês vão me ligar?",
    "quero falar com uma pessoa",
    "qual o preço da barrinha?",
    "[áudio]",
    "pare",
  ])("fica em silêncio: %s", (texto) => expect(responder(u(texto))).toBeNull());

  it("não repete a mesma resposta", () => {
    const primeira = responder(u("qual o prazo de entrega?"))!;
    expect(
      responder(
        u("qual o prazo de entrega?"),
        a(primeira.resposta),
        u("e o prazo de entrega mesmo?"),
      ),
    ).toBeNull();
  });
});
