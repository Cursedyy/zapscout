import { describe, expect, it } from "vitest";
import {
  configAgenteSchema,
  configInicialAgente,
  respostaContingenciaAgente,
  respostaDeterministicaAgente,
  revisaoRespostaAgente,
} from "./mimo-agente";
import { formularioAgente, FORMULARIO_REPRESENTANTE_AGENTE } from "./mimo-agente-formularios";
import { perguntaEstadoPoliticaAgente, PERGUNTA_ESTADO_POLITICA } from "./mimo-agente-politica";

const u = (content: string) => ({ role: "user" as const, content });
const a = (content: string) => ({ role: "assistant" as const, content });
// Synthetic reviewed policy: no real company values.
const c = configAgenteSchema.parse({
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
const PEDIDO_DADOS =
  "Para encaminhar seu atendimento, preciso de seu estado e seu ramo de atuação. Assim a equipe já responde a sua dúvida. Pode me informar?";

describe("pedido mínimo sem estado depois da triagem (simulador 09/12/2026, #9)", () => {
  // The state was already asked by triage; the policy answer used to be rejected as a repetition.
  const conversa = [
    u("Oi"), a("Como você se chama?"), u("Ana"), a("O que melhor descreve você?"), u("é consignado?"), a(PEDIDO_DADOS),
    u("é pra vender consignado ???"), a("Em qual estado você pretende revender?"), u("qual o pedido mínimo"),
  ];
  // Intl puts a no-break space after "R$".
  const resumo =
    "O pedido mínimo é R$ 230,00 em ES, com frete incluído (CIF), e R$ 760,00 nos demais estados, com frete por sua conta (FOB). Em qual estado você vai receber?";

  it("informa o mínimo de cada região e pergunta o estado", () => {
    const r = respostaDeterministicaAgente(c, conversa, {})!;
    expect(r.resposta).toBe(resumo);
    expect(r.estado).toBe("agente");
    expect(revisaoRespostaAgente(conversa, r)).toBeNull();
  });

  it("a contingência também chega ao resumo, nunca ao menu de perfil", () => {
    expect(respostaContingenciaAgente(c, conversa, {}).resposta).toBe(resumo);
  });

  it("o resumo continua lido como a pergunta de estado da política", () => {
    expect(perguntaEstadoPoliticaAgente(resumo)).toBe(true);
    expect(perguntaEstadoPoliticaAgente(PERGUNTA_ESTADO_POLITICA)).toBe(true);
    expect(perguntaEstadoPoliticaAgente("Em qual estado você pretende revender?")).toBe(false);
  });

  it("depois do resumo, a resposta com o estado traz a regra dele", () => {
    const r = respostaDeterministicaAgente(c, [...conversa, a(resumo), u("ES")], {})!;
    expect(r.resposta).toMatch(/Para ES, o pedido mínimo é R\$\s230,00/);
  });

  it("sem espaço no tamanho configurado, só a pergunta de estado", () => {
    const curto = { ...c, tamanho: 80 };
    expect(respostaDeterministicaAgente(curto, [u("Qual o pedido mínimo?")], {})?.resposta).toBe(PERGUNTA_ESTADO_POLITICA);
  });
});

describe("consultora de vendas recebe o formulário de representante (#20)", () => {
  it.each(["quero ser consultora de vendas no meu estado", "Sou consultor comercial", "quero ser consultora comercial da MiMo"])(
    "%s",
    (texto) => expect(formularioAgente(texto)).toBe(FORMULARIO_REPRESENTANTE_AGENTE),
  );

  it("vendedora autônoma continua no caminho da revenda", () => {
    expect(formularioAgente("sou vendedora autônoma, quero revender")).toBeNull();
  });

  it("no meio da pergunta de estado, manda o formulário em vez de pedir a sigla", () => {
    const conversa = [
      u("Oi"), a("Como você se chama?"), u("Ana"), a("O que melhor descreve você?"),
      u("não tenho CNPJ, posso revender?"), a("Em qual estado você pretende revender?"),
      u("quero ser consultora de vendas no meu estado"),
    ];
    const r = respostaDeterministicaAgente(c, conversa, {})!;
    expect(r.resposta).toBe(FORMULARIO_REPRESENTANTE_AGENTE);
    expect(r.motivo).toBe("representacao");
  });
});
