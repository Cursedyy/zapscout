import { expect, it } from "vitest";
import {
  configInicialAgente, memoriaClienteAgente, MINIMO_ACEITO_AGENTE, MINIMO_ACEITO_LEGADO_AGENTE, MINIMO_RECUSADO_LEGADO_AGENTE,
  MINIMO_SEM_CONFIRMACAO_LEGADO_AGENTE, ofertaVarejoAgente, recusaMinimoParaConsumoAgente, respostaDeterministicaAgente,
  valorMinimoAceitoAgente, type DadosAgente,
} from "./mimo-agente";
import {
  PERGUNTA_MINIMO_REFORMULADA_AGENTE as reformulada, PERGUNTA_MINIMO_REFORMULADA_LEGADO_AGENTE as reformuladaLegado,
  PERGUNTA_MINIMO_REVENDA_AGENTE as pergunta, PERGUNTA_MINIMO_REVENDA_LEGADO_AGENTE as perguntaLegado,
  PERGUNTA_MINIMO_REDUZIDO_AGENTE, opcoesPerguntaAgente, respondeOutroMenuAgente, textoOpcaoAgente,
} from "./mimo-agente-opcoes";

const u = (content: string) => ({ role: "user" as const, content });
const a = (content: string) => ({ role: "assistant" as const, content });
const c = { ...configInicialAgente, varejo: { url: "https://loja.example/", cupom: "MIMO", cupomAutoaplicado: false, revisado: true } };
const nome: DadosAgente = { nome: { valor: "Ana", evidencia: "Ana" } };
const inicio = [u("Ana"), a("O que melhor descreve você?"), u("Quero revender")];
const responder = (msgs: { role: "user" | "assistant"; content: string }[], dados = nome) => respostaDeterministicaAgente(c, msgs, dados)!;

it("conversas novas perguntam e registram o mínimo de R$ 1.500,00", () => {
  expect(pergunta).toContain("R$ 1.500,00");
  expect(reformulada).toContain("R$ 1.500,00");
  expect(responder([u("Quero revender")]).resposta).toBe(pergunta);
  expect(memoriaClienteAgente([...inicio, a(pergunta), u("Sim")], nome).minimo_revenda?.valor).toBe(MINIMO_ACEITO_AGENTE);
});

it("mantém os textos antigos de R$ 1.000,00 como legado", () => {
  expect(perguntaLegado).toContain("R$ 1.000,00");
  expect(reformuladaLegado).toContain("R$ 1.000,00");
  expect(MINIMO_ACEITO_LEGADO_AGENTE).toBe("Aceitou o pedido mínimo de R$ 1.000,00");
});

it.each([perguntaLegado, reformuladaLegado])("a pergunta antiga ainda mostra os botões Sim/Não: %s", texto => {
  expect(opcoesPerguntaAgente(texto)).toEqual(["Sim|mimo_minimo_sim", "Não|mimo_minimo_nao"]);
  expect(respondeOutroMenuAgente(texto, "Sim, concordo")).toBe(true);
});

it.each(["Sim", textoOpcaoAgente("mimo_minimo_sim")!])("'%s' à pergunta antiga ainda conta como aceite de R$ 1.000,00", texto => {
  const msgs = [...inicio, a(perguntaLegado), u(texto)];
  expect(memoriaClienteAgente(msgs, nome).minimo_revenda).toEqual({ valor: MINIMO_ACEITO_LEGADO_AGENTE, evidencia: texto });
  const r = responder(msgs);
  expect(r.dados.minimo_revenda?.valor).toBe(MINIMO_ACEITO_LEGADO_AGENTE);
  expect(r.resposta).toContain("Em qual estado");
  expect(r.resposta).not.toBe(pergunta);
  expect(r.resposta).not.toBe(reformulada);
});

it("recusa à pergunta antiga leva à oferta de compra pessoal", () => {
  const msgs = [...inicio, a(perguntaLegado), u("Não, achei caro")];
  expect(memoriaClienteAgente(msgs, nome).minimo_revenda?.valor).toBe(MINIMO_RECUSADO_LEGADO_AGENTE);
  // First refusal gets the R$ 800,00 offer (09/12/2026); only refusing it too is own use.
  expect(recusaMinimoParaConsumoAgente([...inicio, a(perguntaLegado), u("Não")])).toBe(false);
  expect(responder(msgs).resposta).toBe(PERGUNTA_MINIMO_REDUZIDO_AGENTE);
  expect(responder([...msgs, a(PERGUNTA_MINIMO_REDUZIDO_AGENTE), u("Não")]).resposta).toBe(ofertaVarejoAgente(c, true));
});

it("resposta indefinida à pergunta antiga recebe a reformulação nova, uma única vez", () => {
  const msgs = [...inicio, a(perguntaLegado), u("Talvez")];
  expect(responder(msgs).resposta).toBe(reformulada);
  const depois = [...msgs, a(reformulada), u("Sim")];
  expect(memoriaClienteAgente(depois, nome).minimo_revenda?.valor).toBe(MINIMO_ACEITO_AGENTE);
});

it("resposta indefinida à reformulação antiga encerra a insistência", () => {
  const msgs = [...inicio, a(perguntaLegado), u("Talvez"), a(reformuladaLegado), u("Talvez")];
  const r = responder(msgs);
  expect(r.dados.minimo_revenda?.valor).toBe(MINIMO_SEM_CONFIRMACAO_LEGADO_AGENTE);
  expect(r.resposta).toContain("Em qual estado");
});

it("aceite antigo salvo nos dados da conversa continua valendo e não repete a pergunta", () => {
  const salvos: DadosAgente = { ...nome, minimo_revenda: { valor: MINIMO_ACEITO_LEGADO_AGENTE, evidencia: "Sim" } };
  const r = responder([u("Quero revender")], salvos);
  expect(r.resposta).not.toBe(pergunta);
  expect(r.resposta).toContain("Em qual estado");
  expect(r.dados.minimo_revenda?.valor).toBe(MINIMO_ACEITO_LEGADO_AGENTE);
});

it("informa o valor efetivamente aceito", () => {
  expect(valorMinimoAceitoAgente(MINIMO_ACEITO_AGENTE)).toBe("R$ 1.500,00");
  expect(valorMinimoAceitoAgente(MINIMO_ACEITO_LEGADO_AGENTE)).toBe("R$ 1.000,00");
  expect(valorMinimoAceitoAgente(MINIMO_RECUSADO_LEGADO_AGENTE)).toBeNull();
  expect(valorMinimoAceitoAgente(undefined)).toBeNull();
});
