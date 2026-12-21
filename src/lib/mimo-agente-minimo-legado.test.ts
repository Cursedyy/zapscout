import { expect, it } from "vitest";
import {
  configInicialAgente, memoriaClienteAgente, minimoAceitoAgente, minimoRecusadoAgente, minimoSemConfirmacaoAgente,
  MINIMO_ACEITO_REDUZIDO_AGENTE, ofertaVarejoAgente, recusaMinimoParaConsumoAgente, respostaDeterministicaAgente,
  valorMinimoAceitoAgente, type DadosAgente,
} from "./mimo-agente";
import {
  PERGUNTA_MINIMO_REFORMULADA_AGENTE as reformulada, PERGUNTA_MINIMO_REFORMULADA_LEGADO_AGENTE as reformuladaLegado,
  PERGUNTA_MINIMO_REVENDA_AGENTE as pergunta, PERGUNTA_MINIMO_REVENDA_LEGADO_AGENTE as perguntaLegado,
  PERGUNTA_MINIMO_REVENDA_SC_AGENTE as perguntaSc, opcoesPerguntaAgente, perguntaMinimoRevendaAgente, respondeOutroMenuAgente, textoOpcaoAgente,
} from "./mimo-agente-opcoes";

const u = (content: string) => ({ role: "user" as const, content });
const a = (content: string) => ({ role: "assistant" as const, content });
const c = { ...configInicialAgente, varejo: { url: "https://loja.example/", cupom: "MIMO", cupomAutoaplicado: false, revisado: true } };
const nome: DadosAgente = { nome: { valor: "Ana", evidencia: "Ana" } };
const inicio = [u("Ana"), a("O que melhor descreve você?"), u("Quero revender"), a("Em qual estado você pretende revender?"), u("SP")];
const responder = (msgs: { role: "user" | "assistant"; content: string }[], dados = nome) => respostaDeterministicaAgente(c, msgs, dados)!;
const RAMO = "ramo de atuação";

it("conversas novas perguntam e registram R$ 800,00 em todo estado (owner 21/12/2026)", () => {
  expect(pergunta).toContain("R$ 800,00");
  expect(reformulada).toContain("R$ 800,00");
  expect(perguntaSc).toContain("R$ 800,00");
  expect(responder([u("Quero revender")], { ...nome, cidade_uf: { valor: "SP", evidencia: "SP" },
    estabelecimento: { valor: "Mercado", evidencia: "Mercado" } }).resposta).toBe(pergunta);
  expect(memoriaClienteAgente([...inicio, a(pergunta), u("Sim")], nome).minimo_revenda?.valor).toBe(minimoAceitoAgente("R$ 800,00"));
});

it("a pergunta de R$ 1.000,00 (10 a 21/12/2026) ainda é lida do histórico com o valor perguntado", () => {
  const antiga = perguntaMinimoRevendaAgente("R$ 1.000,00");
  expect(opcoesPerguntaAgente(antiga)).toEqual(["Sim|mimo_minimo_sim", "Não|mimo_minimo_nao"]);
  expect(memoriaClienteAgente([...inicio, a(antiga), u("Sim")], nome).minimo_revenda?.valor).toBe(minimoAceitoAgente("R$ 1.000,00"));
  expect(memoriaClienteAgente([...inicio, a(antiga), u("Não, achei caro")], nome).minimo_revenda?.valor).toBe(minimoRecusadoAgente("R$ 1.000,00"));
});

it("mantém os textos de R$ 1.500,00 (02 a 10/12/2026) como legado", () => {
  expect(perguntaLegado).toContain("R$ 1.500,00");
  expect(reformuladaLegado).toContain("R$ 1.500,00");
  expect(minimoAceitoAgente("R$ 1.500,00")).toBe("Aceitou o pedido mínimo de R$ 1.500,00");
});

it.each([perguntaLegado, reformuladaLegado, perguntaSc])("toda pergunta de mínimo mostra os botões Sim/Não: %s", texto => {
  expect(opcoesPerguntaAgente(texto)).toEqual(["Sim|mimo_minimo_sim", "Não|mimo_minimo_nao"]);
  expect(respondeOutroMenuAgente(texto, "Sim, concordo")).toBe(true);
});

it.each(["Sim", textoOpcaoAgente("mimo_minimo_sim")!])("'%s' à pergunta antiga ainda conta como aceite de R$ 1.500,00", texto => {
  const msgs = [...inicio, a(perguntaLegado), u(texto)];
  expect(memoriaClienteAgente(msgs, nome).minimo_revenda).toEqual({ valor: minimoAceitoAgente("R$ 1.500,00"), evidencia: texto });
  const r = responder(msgs);
  expect(r.dados.minimo_revenda?.valor).toBe(minimoAceitoAgente("R$ 1.500,00"));
  expect(r.resposta).toContain(RAMO);
  expect(r.resposta).not.toBe(pergunta);
  expect(r.resposta).not.toBe(reformulada);
});

it("recusa à pergunta antiga leva direto à oferta de compra pessoal", () => {
  const msgs = [...inicio, a(perguntaLegado), u("Não, achei caro")];
  expect(memoriaClienteAgente(msgs, nome).minimo_revenda?.valor).toBe(minimoRecusadoAgente("R$ 1.500,00"));
  expect(recusaMinimoParaConsumoAgente([...inicio, a(perguntaLegado), u("Não")])).toBe(true);
  expect(responder(msgs).resposta).toBe(ofertaVarejoAgente(c, true));
});

it("resposta indefinida à pergunta antiga recebe a reformulação do valor atual, uma única vez", () => {
  const msgs = [...inicio, a(perguntaLegado), u("Talvez")];
  expect(responder(msgs).resposta).toBe(reformulada);
  const depois = [...msgs, a(reformulada), u("Sim")];
  expect(memoriaClienteAgente(depois, nome).minimo_revenda?.valor).toBe(minimoAceitoAgente("R$ 800,00"));
});

it("resposta indefinida à reformulação antiga encerra a insistência", () => {
  const msgs = [...inicio, a(perguntaLegado), u("Talvez"), a(reformuladaLegado), u("Talvez")];
  const r = responder(msgs);
  expect(r.dados.minimo_revenda?.valor).toBe(minimoSemConfirmacaoAgente("R$ 1.500,00"));
  expect(r.resposta).toContain(RAMO);
});

it("aceite antigo salvo nos dados da conversa continua valendo e não repete a pergunta", () => {
  const salvos: DadosAgente = { ...nome, cidade_uf: { valor: "SP", evidencia: "SP" },
    minimo_revenda: { valor: minimoAceitoAgente("R$ 1.500,00"), evidencia: "Sim" } };
  const r = responder([u("Quero revender")], salvos);
  expect(r.resposta).not.toBe(pergunta);
  expect(r.resposta).toContain(RAMO);
  expect(r.dados.minimo_revenda?.valor).toBe(minimoAceitoAgente("R$ 1.500,00"));
});

it("informa o valor efetivamente aceito", () => {
  expect(valorMinimoAceitoAgente(minimoAceitoAgente("R$ 1.500,00"))).toBe("R$ 1.500,00");
  expect(valorMinimoAceitoAgente(minimoAceitoAgente("R$ 1.000,00"))).toBe("R$ 1.000,00");
  expect(valorMinimoAceitoAgente(minimoAceitoAgente("R$ 800,00"))).toBe("R$ 800,00");
  expect(valorMinimoAceitoAgente(MINIMO_ACEITO_REDUZIDO_AGENTE)).toBe("R$ 800,00 (cartão ou Pix)");
  expect(valorMinimoAceitoAgente(minimoRecusadoAgente("R$ 800,00"))).toBeNull();
  expect(valorMinimoAceitoAgente(undefined)).toBeNull();
});
