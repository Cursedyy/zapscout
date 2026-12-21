import { expect, it } from "vitest";
import { configInicialAgente, respostaDeterministicaAgente, type MensagemAgente } from "./mimo-agente";
import {
  ABERTURA_AGENTE as ABERTURA,
  PERGUNTA_ASSUNTO_AGENTE as MENU,
  PERGUNTA_MINIMO_REVENDA_AGENTE as MINIMO,
  PERGUNTA_NOME_AGENTE as NOME,
  PERGUNTA_RAMO_AGENTE as RAMO,
  opcoesPerguntaAgente,
} from "./mimo-agente-opcoes";
import { sequenciaInicialAgente } from "./mimo-agente-sequencia";

const lead = (content: string): MensagemAgente => ({ role: "user", content });
const agente = (content: string): MensagemAgente => ({ role: "assistant", content });
const aberturas = [
  "Oi", "Quero ser distribuidor MiMo no Sul", "Quero revender", "Me passa a tabela de preços?",
  "Quero ser representante", "Sou influenciadora e quero parceria", "Quero comprar para mim", "[imagem]",
];
// Owner 21/12/2026: the profile comes first, before the name, so nobody outside the profile is qualified.
it.each(aberturas)("todo lead: menu de perfil primeiro (%s)", (texto) => {
  expect(sequenciaInicialAgente([lead(texto)], {})?.resposta).toBe("Olá! Aqui é o atendimento da MiMo. O que melhor descreve você?");
  expect(ABERTURA).toBe("Olá! Aqui é o atendimento da MiMo. O que melhor descreve você?");
  expect(opcoesPerguntaAgente(ABERTURA)).toHaveLength(9);
  expect(sequenciaInicialAgente([lead(texto), agente(ABERTURA), lead("Quero revender")], {})).toBeNull();
});
it("conversa aberta antes com o nome recebe o menu depois do nome", () => {
  const legado = "Olá! Aqui é o atendimento da MiMo. Como você se chama?";
  const r = sequenciaInicialAgente([lead("Oi"), agente(legado), lead("Ana")], {});
  expect(r?.resposta).toBe(MENU);
  expect(r?.dados.nome?.valor).toBe("Ana");
});
it("pergunta com resposta da ficha (Tem glúten?): responde e mostra o menu de perfil", () => {
  const r = sequenciaInicialAgente([lead("Tem glúten?")], {})?.resposta;
  expect(r).toBe(
    "Olá! Aqui é o atendimento da MiMo. Quase toda a linha MiMo é sem glúten. A exceção é o macarrão instantâneo, que contém glúten.\n\nO que melhor descreve você?",
  );
  expect(opcoesPerguntaAgente(r!)).toHaveLength(9);
});
it("não repete o nome já conhecido e não trava quem não diz o nome", () => {
  expect(sequenciaInicialAgente([lead("Oi")], { nome: { valor: "Ana", evidencia: "Ana" } })?.resposta).toBe(MENU);
  // A greeting right after the menu gets the same menu, which the worker suppresses (it is still on screen).
  expect(sequenciaInicialAgente([lead("Oi"), agente(ABERTURA), lead("Oi, tudo bem?")], {})?.resposta).toBe(MENU);
  expect(sequenciaInicialAgente([lead("Oi"), agente(NOME), lead("quanto custa?")], {})?.resposta).toBe(MENU);
});
it.each(["pare de mandar mensagem", "quero falar com um atendente", "Preciso de suporte"])("respeita %s", (t) => {
  expect(sequenciaInicialAgente([lead(t)], {})).toBeNull();
});
it("conversa em andamento não volta ao começo", () => {
  expect(sequenciaInicialAgente([lead("Oi"), agente("Em qual estado você pretende revender?"), lead("SP")], {})).toBeNull();
});
// Owner 14/12/2026: state, then branch, then the minimum of that state (SC R$ 800,00, others R$ 1.000,00).
it.each(aberturas.filter((t) => t !== "[imagem]"))("revendedor segue por botões: nome, estado, ramo e mínimo (%s)", (texto) => {
  const m = [lead(texto), agente(ABERTURA), lead("Quero revender")];
  const passo = () => respostaDeterministicaAgente(configInicialAgente, m, {}, false, true)?.resposta ?? "";
  expect(passo()).toBe(NOME);
  m.push(agente(NOME), lead("Ana"));
  const uf = passo();
  expect(uf).toContain("estado");
  m.push(agente(uf), lead("SP"));
  expect(passo()).toBe(RAMO);
  m.push(agente(RAMO), lead("Mercado"));
  expect(passo()).toBe(MINIMO);
  m.push(agente(MINIMO), lead("Sim, concordo"));
  expect(respostaDeterministicaAgente(configInicialAgente, m, {}, false, true))
    .toMatchObject({ estado: "humano", motivo: "pre_qualificacao_pendente_revisao" });
});
it("em SC o mínimo perguntado é de R$ 800,00", () => {
  const m = [lead("Oi"), agente(NOME), lead("Ana"), agente(MENU), lead("Quero revender"), agente("Em qual estado você pretende revender?"), lead("SC"),
    agente(RAMO), lead("Mercado")];
  expect(respostaDeterministicaAgente(configInicialAgente, m, {}, false, true)?.resposta)
    .toBe("Nosso pedido mínimo para revender é de R$ 800,00. Você concorda com esse valor?");
});
