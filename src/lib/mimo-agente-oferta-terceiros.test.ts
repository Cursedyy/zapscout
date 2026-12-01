import { expect, it } from "vitest";
import {
  configInicialAgente, ofertaDeTerceirosAgente, ofertaDeTerceirosOrientadaAgente,
  respostaDeterministicaAgente, RESPOSTA_OFERTA_TERCEIROS_AGENTE,
} from "./mimo-agente";

const config = { ...configInicialAgente, tamanho: 350 };
const a = (content: string) => ({ role: "assistant" as const, content });
const u = (content: string) => ({ role: "user" as const, content });
const PROPAGANDA = [
  u("[imagem]"), u("[imagem]"), u("https://empresa-sintetica.example"),
  u("[anexo indisponivel]"), u("[anexo indisponivel]"),
];

it("propaganda de outra empresa na abertura não vira triagem nem encaminhamento (caso real)", () => {
  for (const temImagem of [false, true]) {
    const r = respostaDeterministicaAgente(config, PROPAGANDA, {}, false, true, temImagem);
    expect(r).toMatchObject({ resposta: RESPOSTA_OFERTA_TERCEIROS_AGENTE, estado: "agente", encaminhar: false, motivo: "" });
    expect(r?.resposta).not.toMatch(/nome|estado|ramo/);
  }
});

it("a resposta cabe no tamanho padrão e suspende os lembretes de revenda até o contato responder", () => {
  expect(RESPOSTA_OFERTA_TERCEIROS_AGENTE.length).toBeLessThanOrEqual(configInicialAgente.tamanho);
  const depois = [...PROPAGANDA, a(RESPOSTA_OFERTA_TERCEIROS_AGENTE)];
  expect(ofertaDeTerceirosOrientadaAgente(depois)).toBe(true);
  expect(ofertaDeTerceirosOrientadaAgente([...depois, u("Quero revender")])).toBe(false);
  expect(ofertaDeTerceirosOrientadaAgente(PROPAGANDA)).toBe(false);
});

it.each([
  ["interesse na MiMo junto com os arquivos", [...PROPAGANDA, u("Quero revender os produtos de vocês")]],
  ["pergunta do contato", [...PROPAGANDA, u("Vocês atendem Goiânia?")]],
  ["perfil social da própria loja", [u("[imagem]"), u("[imagem]"), u("https://instagram.com/loja.sintetica")]],
  ["link da própria MiMo", [u("[imagem]"), u("[imagem]"), u("https://mimoessepode.com.br/produto")]],
  ["um arquivo só com link", [u("[imagem]"), u("https://empresa-sintetica.example")]],
  ["arquivos sem link", [u("[imagem]"), u("[anexo indisponivel]"), u("[anexo indisponivel]")]],
  ["link sem arquivos", [u("https://empresa-sintetica.example")]],
  ["pedido de pessoa", [...PROPAGANDA, u("Quero falar com um atendente")]],
  ["conversa já iniciada", [u("Oi"), a("Como você se chama?"), ...PROPAGANDA]],
])("não trata como propaganda: %s", (_nome, conversa) => {
  expect(ofertaDeTerceirosAgente(conversa)).toBe(false);
});

// The model's reading of the conversation ("situacao") reaches cases the fixed rule cannot see.
import { finalizarResultadoAgente, RESPOSTA_OFERTA_TERCEIROS_REPETIDA_AGENTE } from "./mimo-agente";
const modelo = (situacao: string) => ({ resposta: "Como você se chama?", dados: {}, encaminhar: false, motivo: "", situacao });
const finalizar = (conversa: (ReturnType<typeof u> | ReturnType<typeof a>)[], situacao: string, dados = {}) =>
  finalizarResultadoAgente(config, conversa, dados, modelo(situacao), new Date(), false, true);
const TEXTO = [u("Boa tarde! Somos uma empresa de empilhadeiras: venda, locação, peças e serviços. Segue nossa apresentação.")];

it("oferta de outra empresa só em texto, lida pelo modelo, recebe a resposta sem triagem", () => {
  expect(finalizar(TEXTO, "oferta_terceiros")).toMatchObject({
    resposta: RESPOSTA_OFERTA_TERCEIROS_AGENTE, estado: "agente", encaminhar: false, motivo: "",
  });
  expect(finalizar(TEXTO, "indefinido").resposta).not.toBe(RESPOSTA_OFERTA_TERCEIROS_AGENTE);
});

it("propaganda que continua recebe uma segunda resposta curta e depois volta ao fluxo normal", () => {
  const segunda = [...PROPAGANDA, a(RESPOSTA_OFERTA_TERCEIROS_AGENTE), u("[anexo indisponivel]")];
  expect(finalizar(segunda, "oferta_terceiros")).toMatchObject({
    resposta: RESPOSTA_OFERTA_TERCEIROS_REPETIDA_AGENTE, estado: "agente", encaminhar: false,
  });
  expect(ofertaDeTerceirosOrientadaAgente([...segunda, a(RESPOSTA_OFERTA_TERCEIROS_REPETIDA_AGENTE)])).toBe(true);
  const terceira = [...segunda, a(RESPOSTA_OFERTA_TERCEIROS_REPETIDA_AGENTE), u("[anexo indisponivel]")];
  const r = finalizar(terceira, "oferta_terceiros");
  expect([RESPOSTA_OFERTA_TERCEIROS_AGENTE, RESPOSTA_OFERTA_TERCEIROS_REPETIDA_AGENTE]).not.toContain(r.resposta);
});

it.each([
  ["interesse em revender", [u("Somos uma distribuidora e queremos revender MiMo")], {}],
  ["pergunta do contato", [u("Somos da empresa sintética. Vocês compram embalagens?")], {}],
  ["pedido de pessoa", [u("Somos da empresa sintética. Quero falar com um atendente")], {}],
  ["pedido para parar", [u("Pare de me enviar mensagens")], {}],
  ["revenda já registrada", [u("Segue nossa apresentação")], { revenda: { valor: "Quero revender", evidencia: "Quero revender" } }],
])("a leitura do modelo não passa por cima das regras do servidor: %s", (_nome, conversa, dados) => {
  const r = finalizar(conversa, "oferta_terceiros", dados);
  expect(r.resposta).not.toBe(RESPOSTA_OFERTA_TERCEIROS_AGENTE);
});

it("situação desconhecida enviada pelo modelo é ignorada, sem rejeitar a resposta", () => {
  expect(() => finalizar([u("Oi")], "qualquer_coisa")).not.toThrow();
  expect(finalizar([u("Oi")], "revenda")).not.toHaveProperty("situacao");
});
