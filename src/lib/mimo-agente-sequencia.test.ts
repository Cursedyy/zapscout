import { expect, it } from "vitest";
import { configInicialAgente, respostaDeterministicaAgente, type MensagemAgente } from "./mimo-agente";
import {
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
it.each(aberturas)("todo lead: nome e depois botões (%s)", (texto) => {
  expect(sequenciaInicialAgente([lead(texto)], {})?.resposta).toBe("Olá! Aqui é o atendimento da MiMo. Como você se chama?");
  const r = sequenciaInicialAgente([lead(texto), agente(NOME), lead("Ana")], {});
  expect(r?.resposta).toBe(MENU);
  expect(r?.dados.nome?.valor).toBe("Ana");
  expect(opcoesPerguntaAgente(MENU)).toHaveLength(5);
  expect(sequenciaInicialAgente([lead(texto), agente(NOME), lead("Ana"), agente(MENU), lead("Quero revender")], {})).toBeNull();
});
it("pergunta com resposta da ficha (Tem glúten?): responde e segue com o nome (10/12/2026)", () => {
  expect(sequenciaInicialAgente([lead("Tem glúten?")], {})?.resposta).toBe(
    "Olá! Aqui é o atendimento da MiMo. Quase toda a linha MiMo é sem glúten. A exceção é o macarrão instantâneo, que contém glúten.\n\nComo você se chama?",
  );
  const r = sequenciaInicialAgente([lead("Tem glúten?"), agente(NOME), lead("Ana")], {});
  expect(r?.resposta).toBe(MENU);
});
it("não repete o nome já conhecido e não trava quem não diz o nome", () => {
  expect(sequenciaInicialAgente([lead("Oi")], { nome: { valor: "Ana", evidencia: "Ana" } })?.resposta).toBe(MENU);
  expect(sequenciaInicialAgente([lead("Oi"), agente(NOME), lead("quanto custa?")], {})?.resposta).toBe(MENU);
});
it.each(["pare de mandar mensagem", "quero falar com um atendente", "Preciso de suporte"])("respeita %s", (t) => {
  expect(sequenciaInicialAgente([lead(t)], {})).toBeNull();
});
it("conversa em andamento não volta ao começo", () => {
  expect(sequenciaInicialAgente([lead("Oi"), agente("Em qual estado você pretende revender?"), lead("SP")], {})).toBeNull();
});
// Owner 14/12/2026: state, then branch, then the minimum of that state (SC R$ 800,00, others R$ 1.000,00).
it.each(aberturas.filter((t) => t !== "[imagem]"))("revendedor segue por botões: estado, ramo e mínimo (%s)", (texto) => {
  const m = [lead(texto), agente(NOME), lead("Ana"), agente(MENU), lead("Quero revender")];
  const passo = () => respostaDeterministicaAgente(configInicialAgente, m, {}, false, true)?.resposta ?? "";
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
