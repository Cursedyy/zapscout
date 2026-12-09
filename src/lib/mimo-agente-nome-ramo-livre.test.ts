import { describe, expect, it } from "vitest";
import {
  configInicialAgente,
  finalizarResultadoAgente,
  memoriaClienteAgente,
  respostaDeterministicaAgente,
} from "./mimo-agente";

const config = { ...configInicialAgente, tamanho: 350 };
const a = (content: string) => ({ role: "assistant" as const, content });
const u = (content: string) => ({ role: "user" as const, content });

// Synthetic version of a real Click-to-WhatsApp conversation (store-chain ad).
const conversa = [
  u("Olá! Sou de uma loja de produtos naturais e quero os produtos MiMo."),
  a("Como você se chama?"),
  u("Rosilda. Sou nutricionista, estou abrindo uma conveniência/mercadinho. Pretendo variar bastante, o anúncio apareceu pra mim e gostaria de saber sobre composição e preços"),
];
const SO_ESTADO = "Para encaminhar seu atendimento, preciso de seu estado. Assim a equipe já responde a sua dúvida. Pode me informar?";

describe("nome e ramo em resposta livre à pergunta do nome", () => {
  it("guarda o nome e o ramo e pede só o estado (caso real)", () => {
    const memoria = memoriaClienteAgente(conversa, {});
    expect(memoria.nome?.valor).toBe("Rosilda");
    expect(memoria.estabelecimento?.valor).toMatch(/conveni[eê]ncia\/mercadinho/);
    const r = respostaDeterministicaAgente(config, conversa, {});
    expect(r).toMatchObject({ estado: "agente", encaminhar: false, resposta: SO_ESTADO });
    expect(r?.dados.nome?.valor).toBe("Rosilda");
  });

  it("pede só o estado mesmo quando o rascunho do modelo repete os três dados", () => {
    const r = finalizarResultadoAgente(config, conversa, {}, {
      resposta: "Para encaminhar seu atendimento, preciso de seu nome, seu estado e seu ramo de atuação. Pode me informar?",
      dados: {}, encaminhar: true, motivo: "condicao_comercial", situacao: "revenda",
    }, new Date(), false, true);
    expect(r).toMatchObject({ estado: "agente", encaminhar: false, resposta: SO_ESTADO });
    expect(r.dados.nome?.valor).toBe("Rosilda");
  });
});

const respostaAoNome = (texto: string) => memoriaClienteAgente([
  u("Oi, quero saber dos produtos"), a("Como você se chama?"), u(texto),
], {});

describe("nome no início de uma resposta mais longa", () => {
  it.each([
    ["Ana. Sou confeiteira e quero revender", "Ana"],
    ["Ana, tenho uma loja no centro", "Ana"],
    ["Sou a Ana e tenho uma loja", "Ana"],
    ["Sou o Carlos", "Carlos"],
    ["Me chamo Ana Paula, tenho interesse", "Ana Paula"],
    ["Bom dia! Ana Paula. Quero revender", "Ana Paula"],
    ["Ana\nquero revender", "Ana"],
  ])("guarda o nome de %j", (texto, nome) => {
    expect(respostaAoNome(texto).nome?.valor).toBe(nome);
  });

  it.each([
    "Quero revender",
    "Bom dia",
    "Qual valor?",
    "Certo. Quero revender",
    "Olá, quero revender",
    "Sou a dona de uma loja",
    "Sou Nutricionista, quero revender",
    "Padaria, quero revender",
    "SP, tenho uma loja",
    "Minas Gerais. Quero revender",
    "Obrigada, quero o catálogo",
  ])("não inventa nome em %j", (texto) => {
    expect(respostaAoNome(texto).nome).toBeUndefined();
  });
});

describe("ramo contado numa frase livre", () => {
  it.each([
    ["Estou abrindo uma conveniência/mercadinho", "conveniência/mercadinho"],
    ["tenho uma mercearia no bairro", "mercearia"],
    ["Vou abrir um empório", "empório"],
    ["Ana, tenho um mercadinho em Recife", "mercadinho"],
    ["Sou dona de uma padaria", "padaria"],
    ["Trabalho numa farmácia", "farmácia"],
    ["Tenho uma loja de conveniência", "loja de conveniência"],
  ])("preenche o ramo com %j", (texto, ramo) => {
    expect(respostaAoNome(texto).estabelecimento?.valor).toBe(ramo);
  });

  it.each([
    "Não tenho mercado ainda",
    "Tenho uma dúvida sobre o preço",
    "Quero revender",
    "Tenho interesse em revender",
    "Vocês vendem para mercado?",
  ])("não inventa ramo em %j", (texto) => {
    expect(respostaAoNome(texto).estabelecimento).toBeUndefined();
  });
});
