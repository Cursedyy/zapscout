import { describe, expect, it } from "vitest";
import {
  configInicialAgente,
  encerramentoRevendaAgente,
  memoriaClienteAgente,
  respostaDeterministicaAgente,
  respostaSeguraAgente,
  type DadosAgente,
  type MensagemAgente,
} from "./mimo-agente";
import { textoAlertaQuente } from "./mimo-agente-quentes";
import {
  PERGUNTA_ASSUNTO_AGENTE,
  PERGUNTA_MINIMO_REVENDA_AGENTE,
  PERGUNTA_NEGOCIO_AGENTE as NEGOCIO,
  PERGUNTA_NOME_AGENTE,
  PERGUNTA_RAMO_AGENTE,
  PERGUNTA_UF_REVENDA_AGENTE,
  opcoesPerguntaAgente,
  textoOpcaoAgente,
} from "./mimo-agente-opcoes";

const c = { ...configInicialAgente, tamanho: 350 };
const u = (content: string) => ({ role: "user" as const, content });
const a = (content: string) => ({ role: "assistant" as const, content });
const EXEMPLO = "Que tipo de produto ou serviço você vende ou pretende vender?";
// Real case of 14/12/2026 (synthetic name): a job was accepted as the branch and the lead was handed off.
const ateRamo = [
  u("Olá! Quero revender as barrinhas MiMo."), a(PERGUNTA_NOME_AGENTE), u("Lorena"),
  a(PERGUNTA_ASSUNTO_AGENTE), u("Quero revender"), a(PERGUNTA_UF_REVENDA_AGENTE), u("Curitiba pr"),
  a(PERGUNTA_MINIMO_REVENDA_AGENTE), u("Sim, concordo"), a(PERGUNTA_RAMO_AGENTE),
];
// Same last steps of the worker, with and without the data saved by the previous turn.
function responder(m: MensagemAgente[], salvos: DadosAgente = {}) {
  return respostaSeguraAgente(c, m, salvos,
    encerramentoRevendaAgente(m, salvos) ?? respostaDeterministicaAgente(c, m, salvos, false, true));
}
const aposNegocio = [...ateRamo, u("Eu sou operadora de maquina"), a(NEGOCIO)];

describe("profissão respondida no lugar do ramo", () => {
  it.each([
    "Eu sou operadora de maquina", "Motorista de aplicativo", "Sou professora", "Trabalho como auxiliar de produção",
    "Técnica de enfermagem", "dona de casa", "Aposentado.",
  ])("%s: pergunta do negócio antes de encaminhar", (texto) => {
    expect(responder([...ateRamo, u(texto)])).toMatchObject({ estado: "agente", encaminhar: false, resposta: NEGOCIO });
  });

  it.each([
    "Padaria", "Confeiteira", "Perfumes maquiagem", "Sou professora e tenho uma loja", "Motorista e vendo doces",
    "Revendo por conta própria", "Mecânica",
  ])("%s: continua valendo como ramo", (texto) => {
    expect(responder([...ateRamo, u(texto)])).toMatchObject({ estado: "humano", motivo: "pre_qualificacao_pendente_revisao" });
  });

  it("profissão e botão Pessoa física no mesmo bloco valem como conta própria", () => {
    const r = responder([...ateRamo, u("Eu sou operadora de maquina"), u("Revendo por conta própria")]);
    expect(r).toMatchObject({ estado: "humano", dados: { estabelecimento: { valor: "Revendo por conta própria" } } });
  });
});

describe("resposta à pergunta do negócio", () => {
  it("tem três botões dentro do limite do WhatsApp", () => {
    expect(opcoesPerguntaAgente(NEGOCIO)).toEqual(["Já tenho um negócio|mimo_negocio_proprio", "Por conta própria|mimo_conta_propria",
      "Ainda não vendo|mimo_sem_negocio"]);
    expect(textoOpcaoAgente("mimo_conta_propria")).toBe("Revendo por conta própria");
  });

  const salvos = memoriaClienteAgente([...ateRamo, u("Eu sou operadora de maquina")], {});
  describe.each([["sem dados salvos", {}], ["com a profissão salva", salvos]])("%s", (_nome, d) => {
    it.each([
      "Revendo por conta própria", "por conta própria", "Não, vou revender por conta própria",
      "Vou revender", "Autônoma",
    ])("%s: encaminha como pessoa física", (texto) => {
      const r = responder([...aposNegocio, u(texto)], d);
      expect(r).toMatchObject({ estado: "humano", motivo: "pre_qualificacao_pendente_revisao",
        dados: { estabelecimento: { valor: "Revendo por conta própria" } } });
    });

    // Owner 21/12/2026: who sells nothing today leaves with the site and the representative form, unqualified.
    it.each(["Não", "Ainda não tenho", textoOpcaoAgente("mimo_sem_negocio")!, "Estou desempregada"])("%s: sai do perfil sem encaminhar", (texto) => {
      const r = responder([...aposNegocio, u(texto)], d);
      expect(r).toMatchObject({ estado: "agente", encaminhar: false });
      expect(r?.resposta).toMatch(/^Entendi! Hoje a revenda MiMo é para quem já tem um negócio/);
      expect(r?.resposta).toContain("https://zapscout.com.br/representantes");
    });

    it.each(["Já tenho um negócio", "Sim", "Tenho uma empresa"])("%s: pergunta o que vende e encaminha", (texto) => {
      const m = [...aposNegocio, u(texto)];
      expect(responder(m, d)).toMatchObject({ estado: "agente", resposta: EXEMPLO });
      expect(responder([...m, a(EXEMPLO), u("Vendo doces")], d)).toMatchObject({
        estado: "humano", dados: { estabelecimento: { valor: "Vendo doces" } } });
    });

    it("negócio descrito na resposta vira o ramo", () => {
      expect(responder([...aposNegocio, u("Tenho uma padaria")], d)).toMatchObject({ estado: "humano" });
      expect(responder([...aposNegocio, u("Tenho uma padaria")], d).dados.estabelecimento?.valor).toMatch(/padaria/i);
    });

    it("não repete a pergunta: a profissão segue marcada para a equipe", () => {
      expect(responder([...aposNegocio, u("operadora de maquina")], d)).toMatchObject({
        estado: "humano", dados: { estabelecimento: { valor: "operadora de maquina (negócio não informado)" } } });
      expect(responder([...aposNegocio, u("👍")], d)).toMatchObject({
        estado: "humano", dados: { estabelecimento: { valor: "Eu sou operadora de maquina (negócio não informado)" } } });
    });

    it("pedido de atendente não fica preso", () => {
      expect(responder([...aposNegocio, u("Quero falar com um atendente")], d)).toMatchObject({ estado: "humano", motivo: "atendimento_humano" });
    });

    it("pergunta de preço depois da pergunta do negócio vai para a equipe", () => {
      expect(responder([...aposNegocio, u("Qual o preço da caixa?")], d).estado).toBe("humano");
    });
  });
});

describe("outros caminhos", () => {
  it("tabela de preços: pergunta o negócio uma vez e encaminha", () => {
    const m = [u("Me passa a tabela de preços"), a(PERGUNTA_RAMO_AGENTE), u("Sou motorista")];
    expect(responder(m)).toMatchObject({ estado: "agente", resposta: NEGOCIO });
    expect(responder([...m, a(NEGOCIO), u("Revendo por conta própria")])).toMatchObject({ estado: "humano" });
  });

  it("aviso do grupo mostra pessoa física", () => {
    const { dados } = responder([...aposNegocio, u("Revendo por conta própria")]);
    const aviso = textoAlertaQuente("Lorena", "5511900000000",
      { quente: false, motivos: ["encaminhamento_equipe"], evidencias: [] }, { dados });
    expect(aviso).toContain("Pessoa física, revende por conta própria");
    expect(aviso).not.toContain("Faltou coletar");
  });
});
