import { expect, it } from "vitest";
import {
  configInicialAgente as c,
  pedidoTabelaPrecosAgente,
  respostaDeterministicaAgente,
  respostaSeguraAgente,
  type MensagemAgente,
} from "./mimo-agente";
import { PERGUNTA_RAMO_AGENTE, opcoesPerguntaAgente } from "./mimo-agente-opcoes";

// Synthetic reproduction of a real conversation: catalog sent, then the price list requested.
const base: MensagemAgente[] = [
  { role: "user", content: "Olá! Posso ter mais informações sobre isso?" },
  { role: "assistant", content: "Como você se chama?" },
  { role: "user", content: "Franklin quero catálogo" },
  { role: "assistant", content: "Segue o catálogo de produtos MiMo." },
  { role: "assistant", content: "Olá! Ficou alguma dúvida sobre a revenda MiMo? Se ainda tiver interesse, estou por aqui para te ajudar." },
  { role: "user", content: "Pode pow passa tabela de preços" },
];
const responder = (mensagens: MensagemAgente[], dados = {}) =>
  respostaSeguraAgente(c, mensagens, dados, respostaDeterministicaAgente(c, mensagens, dados, true, true));

it("reconhece pedidos da tabela de preços", () => {
  for (const texto of ["Pode pow passa tabela de preços", "me manda a lista de preços", "Tem tabela de valores?", "TABELA DE PREÇO"])
    expect(pedidoTabelaPrecosAgente(texto)).toBe(true);
  for (const texto of ["Quanto custa a barrinha?", "Qual o pedido mínimo?", "quero o catálogo"])
    expect(pedidoTabelaPrecosAgente(texto)).toBe(false);
});

it("pergunta só o ramo, com os botões, e não pede nome nem estado", () => {
  const r = responder(base);
  expect(r).toMatchObject({ estado: "agente", encaminhar: false, resposta: PERGUNTA_RAMO_AGENTE });
  expect(opcoesPerguntaAgente(r.resposta)).toEqual([
    "Empório|mimo_emporio", "Mercado|mimo_mercado", "Padaria|mimo_padaria", "Farmácia|mimo_farmacia", "Pessoa física|mimo_ramo_pessoa_fisica", "Outro|mimo_ramo_outro",
  ]);
});

it("encaminha à equipe assim que o lead escolhe o ramo", () => {
  const r = responder([...base, { role: "assistant", content: PERGUNTA_RAMO_AGENTE }, { role: "user", content: "Empório" }]);
  expect(r).toMatchObject({ estado: "humano", encaminhar: true, motivo: "condicao_comercial" });
  expect(r.dados.estabelecimento?.valor).toBe("Empório");
  expect(r.resposta).toMatch(/encaminhar sua conversa à equipe/);
});

it("com Outro, pede a descrição do negócio e encaminha com a resposta escrita", () => {
  const ramo = [...base, { role: "assistant" as const, content: PERGUNTA_RAMO_AGENTE }, { role: "user" as const, content: "Outro ramo" }];
  const outro = responder(ramo);
  expect(outro).toMatchObject({ estado: "agente", encaminhar: false });
  expect(outro.resposta).toMatch(/tipo de produto ou serviço/);
  const r = responder([...ramo, { role: "assistant", content: outro.resposta }, { role: "user", content: "Loja de produtos naturais" }]);
  expect(r).toMatchObject({ estado: "humano", encaminhar: true, motivo: "condicao_comercial" });
  expect(r.dados.estabelecimento?.valor).toBe("Loja de produtos naturais");
});

it("não fica preso: sem ramo legível depois de duas perguntas, encaminha assim mesmo", () => {
  const r = responder([
    ...base,
    { role: "assistant", content: PERGUNTA_RAMO_AGENTE },
    { role: "user", content: "?" },
    { role: "assistant", content: "Que tipo de produto ou serviço você vende ou pretende vender?" },
    { role: "user", content: "hmm" },
  ]);
  expect(r).toMatchObject({ estado: "humano", encaminhar: true });
});

it("com o ramo já informado, encaminha direto", () => {
  const r = responder(base, { estabelecimento: { valor: "Mercado", evidencia: "Mercado" } });
  expect(r).toMatchObject({ estado: "humano", encaminhar: true, motivo: "condicao_comercial" });
});

it("outras perguntas de preço continuam pedindo os três dados", () => {
  const r = responder([...base.slice(0, 5), { role: "user", content: "Qual o valor do frete?" }]);
  expect(r.resposta).toMatch(/nome.*estado.*ramo/);
});
