import { describe, expect, it } from "vitest";
import {
  configAgenteSchema,
  configInicialAgente,
  respostaDeterministicaAgente,
  respostaSeguraAgente,
} from "./mimo-agente";
import { FORMULARIO_REPRESENTANTE_AGENTE } from "./mimo-agente-formularios";
import { PREFIXO_DADOS_ENCAMINHAMENTO } from "./mimo-agente-lembretes";
import { temasPoliticaAgente } from "./mimo-agente-politica";
import { textoAlertaQuente } from "./mimo-agente-quentes";

const u = (content: string) => ({ role: "user" as const, content });
const a = (content: string) => ({ role: "assistant" as const, content });
// Real conversation of 04/12/2026 (distributor ad → representative), with synthetic data only.
const inicio = [
  u("Olá! Quero ser distribuidor MiMo no Nordeste,"), a("Como você se chama?"), u("Elisangela"),
  a("Em qual estado você pretende distribuir?"), u("Bahia"), a("Qual é o ramo de atuação da sua distribuidora?"),
];
const investimento = [...inicio, u("Qual o valor do investimento???")];
const ramoParaEncaminhar = `${PREFIXO_DADOS_ENCAMINHAMENTO}seu ramo de atuação. Assim a equipe já responde a sua dúvida. Pode me informar?`;
// Synthetic reviewed policy: no real company values.
const politica = configAgenteSchema.parse({
  ...configInicialAgente,
  conhecimentoRevisado: true,
  politicaComercial: {
    revisada: true,
    regioes: [{ ufs: ["ES"], minimoCentavos: 23000, frete: "CIF" }],
    demais: { minimoCentavos: 76000, frete: "FOB" },
    pix: true,
    cartao: { maxParcelas: 7, juros: "com_juros" },
    boleto: "analise_credito",
    bonificacaoFrete: true,
  },
});

describe("pergunta do investimento no meio da qualificação", () => {
  it("com a política revisada, responde com o pedido mínimo em vez de outra pergunta de ramo", () => {
    const r = respostaDeterministicaAgente(politica, investimento, {})!;
    expect(r.resposta).toContain("pedido mínimo");
    expect(r.resposta).toMatch(/R\$\s760,00/);
    expect(r.resposta).not.toBe("Que tipo de produto ou serviço você vende ou pretende vender?");
    expect(r.estado).toBe("agente");
  });

  it("sem política revisada, reconhece a pergunta e pede o ramo para encaminhar à equipe", () => {
    for (const r of [
      respostaDeterministicaAgente(configInicialAgente, investimento, {})!,
      respostaSeguraAgente(configInicialAgente, investimento, {}, null),
    ]) {
      expect(r.resposta).toBe(ramoParaEncaminhar);
      expect(r.motivo).toBe("condicao_comercial");
      expect(r.estado).toBe("agente");
      expect(r.encaminhar).toBe(false);
    }
  });

  it("a resposta 'representante comercial' depois disso ainda recebe só o formulário e pausa", () => {
    const r = respostaDeterministicaAgente(configInicialAgente,
      [...investimento, a(ramoParaEncaminhar), u("Eu sou representante comercial")], {})!;
    expect(r).toMatchObject({ resposta: FORMULARIO_REPRESENTANTE_AGENTE, estado: "pausada", motivo: "representacao" });
  });

  it("resposta de ramo pouco clara (sem pergunta do lead) continua com o exemplo de ramo", () => {
    const r = respostaSeguraAgente(configInicialAgente,
      [...inicio.slice(0, -1), a("Qual é o seu ramo de atuação?"), u("Ainda não sei muito")], {}, null);
    expect(r.resposta).not.toBe(ramoParaEncaminhar);
  });

  it.each([
    "Qual o valor do investimento???", "Quanto preciso investir?", "Qual o investimento inicial?",
    "Preciso investir quanto?", "Qual o valor inicial?",
  ])("trata '%s' como pergunta do pedido mínimo", (texto) => {
    expect(temasPoliticaAgente(texto).minimo).toBe(true);
  });

  it("não confunde preço de produto com investimento", () => {
    expect(temasPoliticaAgente("Qual o valor da barrinha de proteína?").minimo).toBe(false);
    expect(respostaDeterministicaAgente(configInicialAgente,
      [...inicio, u("Qual o valor da barrinha de proteína?")], {})?.motivo).toBe("preco_produto_pendente");
  });
});

describe("aviso à equipe quando um representante já orientado volta a escrever", () => {
  it("monta o aviso com a mensagem, sem tratar o contato como revenda", () => {
    const texto = textoAlertaQuente("Contato sintético", "5511999990001", {
      quente: false, motivos: ["representante_retorno"],
      evidencias: [{ evento: "sintetico", trecho: "Me envia o catálogo por favor" }],
    }, { lead: "40000000-0000-4000-8000-000000000001" });
    expect(texto).toContain("Representante voltou a escrever");
    expect(texto).toContain("“Me envia o catálogo por favor”");
    expect(texto).toContain("formulário de representante");
    expect(texto).toContain("https://wa.me/5511999990001");
    expect(texto).toContain("mimo/leads?lead=40000000-0000-4000-8000-000000000001");
    expect(texto).not.toMatch(/revender|Novo lead/i);
  });
});
