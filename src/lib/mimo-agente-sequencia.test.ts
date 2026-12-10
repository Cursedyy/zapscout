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
  "Quero ser representante", "Sou influenciadora e quero parceria", "Tem glúten?", "Quero comprar para mim", "[imagem]",
];
it.each(aberturas)("todo lead: nome e depois botões (%s)", (texto) => {
  expect(sequenciaInicialAgente([lead(texto)], {})?.resposta).toBe("Olá! Sou a assistente virtual da MiMo e vou te ajudar com a revenda. Como você se chama?");
  const r = sequenciaInicialAgente([lead(texto), agente(NOME), lead("Ana")], {});
  expect(r?.resposta).toBe(MENU);
  expect(r?.dados.nome?.valor).toBe("Ana");
  expect(opcoesPerguntaAgente(MENU)).toHaveLength(5);
  expect(sequenciaInicialAgente([lead(texto), agente(NOME), lead("Ana"), agente(MENU), lead("Quero revender")], {})).toBeNull();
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
it.each(aberturas.filter((t) => t !== "[imagem]"))("revendedor segue por botões: mínimo, estado e ramo (%s)", (texto) => {
  const m = [lead(texto), agente(NOME), lead("Ana"), agente(MENU), lead("Quero revender")];
  const passo = () => respostaDeterministicaAgente(configInicialAgente, m, {}, false, true)?.resposta ?? "";
  expect(passo()).toBe(MINIMO);
  m.push(agente(MINIMO), lead("Sim, concordo"));
  const uf = passo();
  expect(uf).toContain("estado");
  m.push(agente(uf), lead("SP"));
  expect(passo()).toBe(RAMO);
});
