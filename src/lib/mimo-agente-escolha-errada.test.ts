import { describe, expect, it } from "vitest";
import {
  configInicialAgente,
  finalizarResultadoAgente,
  memoriaClienteAgente,
  respostaDeterministicaAgente,
  type MensagemAgente,
} from "./mimo-agente";
import { escolhaErradaAgente } from "./mimo-agente-escolhas";
import { opcoesPerguntaAgente, perguntaMinimoNoTextoAgente } from "./mimo-agente-opcoes";

const c = { ...configInicialAgente, tamanho: 350 };
const a = (content: string): MensagemAgente => ({ role: "assistant", content });
const u = (content: string): MensagemAgente => ({ role: "user", content });
const proxima = (m: MensagemAgente[], dados = {}) =>
  respostaDeterministicaAgente(c, m, dados, false, true) ??
  finalizarResultadoAgente(
    c,
    m,
    dados,
    { resposta: "Certo!", dados: {}, encaminhar: false, motivo: "" },
    new Date(),
    false,
    true,
  );
const MENU_DE_NOVO = "Sem problemas! Vamos de novo.\n\nO que melhor descreve você?";
// Caso real 04/12/2026 (Isabele, PB): tocou "Distribuidor(a)", respondeu o estado e, na pergunta do ramo,
// disse que apertou errado. O agente gravou a frase como ramo e encaminhou à equipe.
const isabele = [
  u("Olá! Tenho interesse nos produtos MiMo."),
  a("Como você se chama?"),
  u("Isabele"),
  a("O que melhor descreve você?"),
  u("Quero distribuir"),
  a("Em qual estado você pretende distribuir?"),
  u("PB"),
  a("Qual é o ramo de atuação da sua distribuidora?"),
];

describe("lead que apertou o botão errado no menu de perfil", () => {
  it("manda o menu de novo, com botões, em vez de encaminhar", () => {
    const r = proxima([...isabele, u("Acho q apertei errado")]);
    expect(r).toMatchObject({ resposta: MENU_DE_NOVO, encaminhar: false, estado: "agente" });
    expect(opcoesPerguntaAgente(r.resposta)?.length).toBeGreaterThan(3);
  });
  it.each([
    "Apertei errado",
    "ops, cliquei no botão errado",
    "Me enganei na opção",
    "escolhi errado, desculpa",
    "Opção errada",
  ])("reconhece %s", (texto) =>
    expect(escolhaErradaAgente([...isabele, u(texto)], {})?.resposta).toBe(MENU_DE_NOVO),
  );
  it("não confunde com ramo, região ou outra frase", () => {
    for (const texto of [
      "Alimentos",
      "Atacado de alimentos naturais",
      "Acho que não tenho ramo ainda",
      "o endereço estava errado",
    ])
      expect(escolhaErradaAgente([...isabele, u(texto)], {})).toBeNull();
  });
  it("a frase nunca vira o ramo e a escolha antiga é descartada", () => {
    const antes = [...isabele, u("Acho q apertei errado"), a(MENU_DE_NOVO)];
    const salvos = {
      nome: { valor: "Isabele", evidencia: "Isabele" },
      revenda: { valor: "Quero distribuir", evidencia: "Quero distribuir" },
    };
    const r = proxima([...antes, u("Quero revender")], salvos);
    expect(perguntaMinimoNoTextoAgente(r.resposta)).not.toBeNull();
    expect(r.dados).toMatchObject({
      nome: { valor: "Isabele" },
      revenda: { valor: "Quero revender" },
    });
    expect(r.dados).not.toHaveProperty("estabelecimento");
    const m = memoriaClienteAgente([...antes, u("Quero ser representante")], salvos);
    expect(m).not.toHaveProperty("revenda");
    expect(m).not.toHaveProperty("estabelecimento");
  });
  it("sem botão de perfil tocado, segue a regra antiga de contato por engano", () => {
    const r = proxima([u("Oi"), a("Como você se chama?"), u("Apertei errado")]);
    expect(r).toMatchObject({ estado: "pausada", motivo: "falta_interesse" });
  });
  it("a frase sozinha, depois de um botão de outro menu, não reabre o perfil", () => {
    const m = [
      ...isabele.slice(0, 4),
      u("Quero revender"),
      a("Nosso pedido mínimo para revender é de R$ 1.500,00. Você concorda com esse valor?"),
      u("Sim, concordo"),
      a("Qual é o seu ramo de atuação?"),
      u("apertei errado"),
    ];
    expect(escolhaErradaAgente(m, {})?.resposta).toBe(MENU_DE_NOVO);
  });
});
