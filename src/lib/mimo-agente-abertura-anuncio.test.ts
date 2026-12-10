import { describe, expect, it } from "vitest";
import { configInicialAgente as c, finalizarResultadoAgente, respostaDeterministicaAgente, type MensagemAgente } from "./mimo-agente";
import { querDistribuirAgente } from "./mimo-agente-opcoes";

// Ready-made first messages of the Dec/2026 B2B WhatsApp ads (MIMO_DISTRIB_*, MIMO_EMPORIOS_*, MIMO_REVENDA).
// Real conversations answered them with the profile menu, and distributors ended up in the representative form.
const aposNome = (abertura: string): MensagemAgente[] => [
  { role: "user", content: abertura },
  { role: "assistant", content: "Como você se chama?" },
  { role: "user", content: "Luciana" },
];
const proxima = (abertura: string) => {
  const m = aposNome(abertura);
  return respostaDeterministicaAgente(c, m, {}, false, true) ??
    finalizarResultadoAgente(c, m, {}, { resposta: "Como posso ajudar?", dados: {}, encaminhar: false, motivo: "" }, new Date(), false, true);
};

describe("abertura pronta dos anúncios B2B", () => {
  it.each([
    "Olá! Quero ser distribuidor MiMo no Sul.",
    "Olá! Quero ser distribuidor MiMo no Nordeste, Centro-Oeste e Norte.",
    "Olá! Vi que a MiMo está nas redes e quero distribuir no Sudeste.",
    "Olá! Quero a tabela de distribuidor MiMo.",
  ])("distribuidor não volta ao menu de perfil: %s", (abertura) => {
    const r = proxima(abertura);
    expect(r?.resposta).toBe("Em qual estado você pretende distribuir?");
    expect(r?.resposta).not.toMatch(/R\$/);
  });

  it.each([
    "Olá! Sou de uma loja Mundo Verde e quero os produtos MiMo.",
    "Olá! Sou de uma loja Cia da Saúde e quero os produtos MiMo.",
    "Olá! Tenho um empório e quero os produtos MiMo.",
    "Olá! Quero revender as barrinhas MiMo.",
    "Olá! Quero conhecer a linha MiMo para revender.",
  ])("loja ou revenda segue para o estado (e depois o mínimo do estado): %s", (abertura) => {
    expect(proxima(abertura)?.resposta).toBe("Em qual estado você pretende revender?");
  });

  it("negação e perguntas sobre distribuição não viram escolha de distribuidor", () => {
    expect(querDistribuirAgente("Não quero distribuir, é para mim")).toBe(false);
    expect(querDistribuirAgente("Vocês têm distribuidor no Paraná?")).toBe(false);
    expect(querDistribuirAgente("Quero distribuir")).toBe(true);
  });
});
