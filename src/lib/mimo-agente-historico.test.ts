import { expect, it } from "vitest";
import type { MensagemAgente } from "./mimo-agente";
import { canonizarHistoricoAgente, TEXTOS_ANTERIORES_AGENTE } from "./mimo-agente-historico";
import { lembreteComPerguntaAgente, perguntaPendenteAgente } from "./mimo-agente-lembretes";
import {
  MODELO_PERGUNTA_MINIMO_AGENTE,
  PERGUNTA_ASSUNTO_AGENTE as MENU,
  PERGUNTA_NOME_AGENTE as NOME,
  perguntaMinimoNoTextoAgente,
  perguntaMinimoRevendaAgente,
} from "./mimo-agente-opcoes";
import { sequenciaInicialAgente } from "./mimo-agente-sequencia";

const lead = (content: string): MensagemAgente => ({ role: "user", content });
const agente = (content: string): MensagemAgente => ({ role: "assistant", content });

it("sem pares, o histórico volta igual (mesmo array)", () => {
  const h = [lead("Oi"), agente(NOME)];
  expect(canonizarHistoricoAgente(h, [])).toBe(h);
});

it("os pares publicados são [antigo, atual] com textos diferentes", () => {
  for (const [antes, depois] of TEXTOS_ANTERIORES_AGENTE) {
    expect(antes).not.toBe(depois);
    expect(antes.includes("{valor}")).toBe(depois.includes("{valor}"));
  }
});

it("troca só as mensagens do agente; a mensagem do lead fica como veio", () => {
  const pares = [["Qual o seu nome, por favor?", NOME]] as const;
  const h = canonizarHistoricoAgente(
    [lead("Qual o seu nome, por favor?"), agente("Oi! Qual o seu nome, por favor?")],
    pares,
  );
  expect(h[0].content).toBe("Qual o seu nome, por favor?");
  expect(h[1].content).toBe(`Oi! ${NOME}`);
});

it("pares em cadeia: um texto mudado duas vezes chega ao atual", () => {
  const pares = [
    ["A pergunta de antes?", "A pergunta do meio?"],
    ["A pergunta do meio?", MENU],
  ] as const;
  expect(canonizarHistoricoAgente([agente("A pergunta de antes?")], pares)[0].content).toBe(MENU);
  expect(canonizarHistoricoAgente([agente("A pergunta do meio?")], pares)[0].content).toBe(MENU);
});

it("modelo com {valor}: mantém o valor que o lead viu", () => {
  const pares = [["Pedido mínimo: {valor}. Topa?", MODELO_PERGUNTA_MINIMO_AGENTE]] as const;
  const [m] = canonizarHistoricoAgente(
    [agente("Perfeito, Ana! Pedido mínimo: R$ 1.500,00. Topa?")],
    pares,
  );
  expect(m.content).toBe(`Perfeito, Ana! ${perguntaMinimoRevendaAgente("R$ 1.500,00")}`);
  expect(perguntaMinimoNoTextoAgente(m.content)).toMatchObject({
    valor: "R$ 1.500,00",
    reformulada: false,
  });
});

it("pergunta do nome reescrita: a conversa que recebeu a antiga ainda grava o nome e segue para o menu", () => {
  const pares = [["Qual o seu nome, por favor?", NOME]] as const;
  const h = canonizarHistoricoAgente(
    [lead("Oi"), agente("Olá! Qual o seu nome, por favor?"), lead("Ana")],
    pares,
  );
  const r = sequenciaInicialAgente(h, {});
  expect(r?.dados.nome?.valor).toBe("Ana");
  expect(r?.resposta).toBe(MENU);
});

it("menu reescrito: o lembrete ainda repete a pergunta pendente", () => {
  const pares = [["Você é de qual perfil?", MENU]] as const;
  const h = canonizarHistoricoAgente(
    [lead("Oi"), agente(NOME), lead("Ana"), agente("Você é de qual perfil?")],
    pares,
  );
  expect(perguntaPendenteAgente(h)).toBe(MENU);
});

it("lembrete reescrito ainda é reconhecido como lembrete", () => {
  const pares = [
    ["Oi de novo! Falta só isto:", "Passando para retomar nossa conversa. Falta só esta resposta:"],
  ] as const;
  const [m] = canonizarHistoricoAgente(
    [agente(`Olá, Ana! Oi de novo! Falta só isto:\n\n${MENU}`)],
    pares,
  );
  expect(lembreteComPerguntaAgente(m.content)).toBe(true);
});
