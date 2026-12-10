import { describe, expect, it } from "vitest";
import { RESPOSTA_LISTA_PRODUTOS_AGENTE, respostaProdutoAgente } from "./mimo-agente-produtos";
import { configInicialAgente, respostaDeterministicaAgente } from "./mimo-agente";

// Product sheets of 09/12/2026 ("Catálogo de ingredientes e tabela nutricional").
describe("respostas de produto", () => {
  it.each([
    ["quais produtos vcs tem", RESPOSTA_LISTA_PRODUTOS_AGENTE],
    ["tem gluten?", /Quase toda a linha MiMo é sem glúten.*macarrão/],
    ["o macarrão tem glúten?", /contém glúten/],
    ["a barrinha tem glúten?", /barrinhas não contêm glúten/],
    ["é sem açúcar?", /Barrinhas, panquecas, geleias/],
    ["o bolo de cenoura é sem açúcar?", /levam açúcar/],
    ["a geleia tem açúcar?", /zero adição de açúcar/],
    [
      "meu filho tem alergia a leite, pode comer?",
      /^Sem leite na ficha: misturas para bolo e Meu Primeiro Bolinho\..*confira sempre o rótulo/,
    ],
    ["o salgadinho tem leite?", /podem conter leite/],
    [
      "quais os ingredientes da barrinha de banana?",
      /Tâmara e banana em pasta, cacau em pó e farelo de aveia/,
    ],
    ["quais os ingredientes da panqueca?", /De qual sabor/],
    [
      "o temperinho hortinha é feito de que? ingredientes",
      /Cebola, alho poró, cenoura, salsa e alho/,
    ],
    ["a barrinha é vegana?", /veganas/],
  ])("%s", (texto, esperada) => {
    const r = respostaProdutoAgente(texto);
    if (typeof esperada === "string") expect(r).toBe(esperada);
    else expect(r).toMatch(esperada);
  });

  it.each([
    "quero revender barrinhas",
    "me manda o catálogo",
    "qual o pedido mínimo?",
    "é vegano?",
  ])("sem resposta de produto: %s", (texto) => expect(respostaProdutoAgente(texto)).toBeNull());

  it("alergia a leite não trata sem lactose como sem leite", () => {
    expect(
      respostaProdutoAgente("minha filha tem alergia a leite, pode comer a barrinha?"),
    ).toBeNull();
    expect(respostaProdutoAgente("tenho alergia a leite, o bolo pode?")).toMatch(/sem leite/);
    expect(respostaProdutoAgente("tenho APLV, posso comer o salgadinho?")).toMatch(
      /podem conter leite/,
    );
  });

  it("respeita o tamanho máximo", () => {
    expect(respostaProdutoAgente("meu filho tem alergia a leite, pode comer?", 120)).toBeNull();
    expect(respostaProdutoAgente("tem gluten?", 120)?.length).toBeLessThanOrEqual(120);
  });

  it("dúvida de produto documentada é respondida em vez de encaminhada", () => {
    const u = (content: string) => ({ role: "user" as const, content });
    const a = (content: string) => ({ role: "assistant" as const, content });
    const r = respostaDeterministicaAgente(
      configInicialAgente,
      [
        u("Oi"),
        a("Como você se chama?"),
        u("Ana"),
        a("O que melhor descreve você?"),
        u("tem gluten?"),
      ],
      { nome: { valor: "Ana", evidencia: "Ana" } },
    );
    expect(r?.resposta).toMatch(/sem glúten/);
    expect(r?.encaminhar).toBe(false);
  });
});

describe("celíaco e aveia (contaminação cruzada não documentada)", () => {
  it.each([
    "Sou celíaca, a barrinha tem glúten?",
    "A panqueca serve para celíaco?",
    "Geleia tem glúten? tenho alergia",
    "Celíaco pode comer o Meu Primeiro Bolinho?",
    "Celíaco pode comer os snacks?",
    "Vocês têm produto para celíaco?",
  ])("%s vai para a equipe", (texto) => {
    expect(respostaProdutoAgente(texto)).toBeNull();
  });
  it("linha com ingredientes documentados e sem aveia continua respondida", () => {
    expect(respostaProdutoAgente("Celíaco pode comer o bolo?")).toMatch(/^As misturas para bolo não contêm glúten\./);
    expect(respostaProdutoAgente("Sou celíaco, o macarrão tem glúten?")).toMatch(/contém glúten/);
  });
  it("sem menção a alergia, a informação do rótulo continua", () => {
    expect(respostaProdutoAgente("A barrinha tem glúten?")).toBe("As barrinhas não contêm glúten.");
  });
});
