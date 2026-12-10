import { describe, expect, it } from "vitest";
import {
  RESPOSTA_CONSIGNADO_AGENTE,
  RESPOSTA_DESCONTO_VOLUME_AGENTE,
  RESPOSTA_ENTREGA_NORTE_AGENTE,
  RESPOSTA_HOMOLOGADA_AGENTE,
  RESPOSTA_PRAZO_ENTREGA_AGENTE,
  RESPOSTA_SEM_CNPJ_AGENTE,
  respostaAprovadaAgente,
} from "./mimo-agente-respostas-aprovadas";

// Owner's answers of 09/12/2026.
describe("homologação fica com a equipe (owner 10/12/2026)", () => {
  it("não confirma homologação nem cita redes", () => {
    expect(RESPOSTA_HOMOLOGADA_AGENTE).toBe("Sobre homologação e redes, quem explica é a nossa equipe comercial.");
    expect(RESPOSTA_HOMOLOGADA_AGENTE).not.toMatch(/\bsim\b|homologada|Mundo Verde/i);
  });
});

describe("respostas aprovadas", () => {
  it.each([
    ["é consignado?", RESPOSTA_CONSIGNADO_AGENTE],
    ["não tenho CNPJ, posso revender?", RESPOSTA_SEM_CNPJ_AGENTE],
    ["precisa ter cnpj?", RESPOSTA_SEM_CNPJ_AGENTE],
    ["posso revender como pessoa física?", RESPOSTA_SEM_CNPJ_AGENTE],
    ["vocês fazem desconto se eu pegar mais?", RESPOSTA_DESCONTO_VOLUME_AGENTE],
    ["tem desconto por volume?", RESPOSTA_DESCONTO_VOLUME_AGENTE],
    ["sou da Mundo Verde, vocês são homologados?", RESPOSTA_HOMOLOGADA_AGENTE],
    ["quanto tempo demora pra chegar", RESPOSTA_PRAZO_ENTREGA_AGENTE],
    ["qual o prazo de entrega?", RESPOSTA_PRAZO_ENTREGA_AGENTE],
    ["vocês entregam no Amapá?", RESPOSTA_ENTREGA_NORTE_AGENTE],
    ["qual prazo pra chegar no Amapá?", RESPOSTA_ENTREGA_NORTE_AGENTE],
    ["sou de Manaus, vocês enviam pra cá?", RESPOSTA_ENTREGA_NORTE_AGENTE],
    ["entregam no Pará?", RESPOSTA_ENTREGA_NORTE_AGENTE],
    ["atendem a região norte?", RESPOSTA_ENTREGA_NORTE_AGENTE],
    ["quanto tempo demora pra chegar em Macapá AP", RESPOSTA_ENTREGA_NORTE_AGENTE],
  ])("%s", (texto, esperada) => expect(respostaAprovadaAgente(texto)).toBe(esperada));

  it.each([
    "meu cnpj é 12.345.678/0001-90",
    "Quero começar a revender como pessoa física",
    "qual o prazo de pagamento?",
    "quero revender na minha loja",
    "qual o pedido mínimo?",
    // Owner 10/12/2026: the R$ 800,00 card/Pix offer was withdrawn; a lower minimum goes to the policy.
    "1500 é muito, tem menor?",
    "tem pedido mínimo menor?",
    "Amapá",
    "sou do Amazonas",
    "sou do Amazonas, atendo mercados",
    "quero mandar para minha loja",
  ])("sem resposta aprovada: %s", (texto) => expect(respostaAprovadaAgente(texto)).toBeNull());
});
