import { describe, expect, it } from "vitest";
import { configInicialAgente, memoriaClienteAgente, objetivoConsumoAgente, respostaDeterministicaAgente, respostaSeguraAgente,
  type DadosAgente } from "./mimo-agente";
import {
  PERGUNTA_MINIMO_REFORMULADA_AGENTE as reformulada,
  PERGUNTA_MINIMO_REVENDA_AGENTE as pergunta,
  PERGUNTA_RAMO_AGENTE,
} from "./mimo-agente-opcoes";

const u = (content: string) => ({ role: "user" as const, content });
const a = (content: string) => ({ role: "assistant" as const, content });
const c = { ...configInicialAgente, varejo: { url: "https://loja.example/", cupom: "MIMO", cupomAutoaplicado: false, revisado: true } };
const nome: DadosAgente = { nome: { valor: "Ana", evidencia: "Ana" } };
// Owner 10/12/2026: state first, then the state's minimum (R$ 1.000,00 outside SC), then the branch.
const inicio = [u("Ana"), a("O que melhor descreve você?"), u("Quero revender"), a("Em qual estado você pretende revender?"), u("SP"), a(pergunta)];
const aceito = "Aceitou o pedido mínimo de R$ 1.000,00";

// The lead taps "Sim" and keeps typing before the agent answers: everything arrives as one block.
describe("aceite do mínimo seguido de outras mensagens antes da resposta", () => {
  it.each([
    ["nome, CNPJ e mensagem cortada", ["Sim, concordo", "Ana Exemplo Souza", "00.000.000 0001-00", "1-"]],
    ["sim digitado", ["Sim", "Ana Exemplo Souza"]],
    ["sim depois dos dados", ["Ana Exemplo Souza", "Sim"]],
    ["sim e saudação", ["Bom dia", "Sim, concordo"]],
    ["tudo em uma mensagem com quebras de linha", ["Sim\nAna Exemplo Souza\n00.000.000/0001-00"]],
    ["sim e agradecimento", ["Aceito", "Muito obrigada"]],
  ])("não pergunta de novo: %s", (_caso, falas) => {
    const msgs = [...inicio, ...falas.map(u)];
    expect(memoriaClienteAgente(msgs, nome).minimo_revenda?.valor).toBe(aceito);
    expect(objetivoConsumoAgente(msgs)).toBe(false);
    const r = respostaDeterministicaAgente(c, msgs, nome)!;
    expect(r).toMatchObject({ estado: "agente", encaminhar: false });
    expect(r.resposta).toContain(PERGUNTA_RAMO_AGENTE);
    expect(respostaSeguraAgente(c, msgs, nome, null).resposta).toContain(PERGUNTA_RAMO_AGENTE);
  });

  it("conversa antiga com o mínimo antes do estado aproveita o estado enviado junto e segue para o ramo", () => {
    const antiga = [u("Ana"), a("O que melhor descreve você?"), u("Quero revender"), a(pergunta)];
    const r = respostaDeterministicaAgente(c, [...antiga, u("Sim, concordo"), u("AM")], nome)!;
    expect(r.dados.minimo_revenda?.valor).toBe(aceito);
    expect(r.dados.cidade_uf?.valor).toBe("AM");
    expect(r.resposta).toContain(PERGUNTA_RAMO_AGENTE);
  });

  it.each([
    ["Sim", "Não"], ["Sim", "Não quero"], ["Sim", "Dá pra parcelar?"], ["Sim", "da pra parcelar"], ["Sim", "mas só mês que vem"],
    ["Sim", "Se tiver desconto"], ["Sim", "achei caro"], ["Sim", "vou pensar"], ["Sim", "só consigo menos"], ["Sim", "apertei errado"],
    ["Sim", "Talvez"], ["Não concordo", "Sim"], ["Sim", "Posso começar com 500 reais"], ["Sim", "Pode ser R$ 800"],
    ["Ana Exemplo Souza", "00.000.000 0001-00"],
  ])("dúvida, condição ou mudança de ideia não vira aceite: %s / %s", (...falas) => {
    const msgs = [...inicio, ...falas.map(u)];
    expect(memoriaClienteAgente(msgs, nome).minimo_revenda?.valor).not.toBe(aceito);
  });

  it("vale também para a pergunta reformulada", () => {
    const msgs = [...inicio, u("Talvez"), a(reformulada), u("Sim, concordo"), u("Ana Exemplo Souza")];
    expect(memoriaClienteAgente(msgs, nome).minimo_revenda?.valor).toBe(aceito);
  });
});
