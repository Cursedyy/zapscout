import { describe, expect, it } from "vitest";
import {
  configAgenteSchema,
  configInicialAgente,
  DUVIDA_EQUIPE_AGENTE,
  finalizarResultadoAgente,
  respostaAntesDaSondagemAgente,
  respostaDeterministicaAgente,
} from "./mimo-agente";
import { PREFIXO_DADOS_ENCAMINHAMENTO, perguntaPendenteAgente } from "./mimo-agente-lembretes";
import { prazoPagamentoAgente, temasPoliticaAgente } from "./mimo-agente-politica";

const u = (content: string) => ({ role: "user" as const, content });
const a = (content: string) => ({ role: "assistant" as const, content });
// Synthetic reviewed policy: no real company values.
const politica = configAgenteSchema.parse({
  ...configInicialAgente,
  conhecimentoRevisado: true,
  politicaComercial: {
    revisada: true,
    regioes: [{ ufs: ["ES"], minimoCentavos: 23000, frete: "CIF" }],
    demais: { minimoCentavos: 76000, frete: "FOB" },
    pix: true,
    pixDescontoPct: 4,
    cartao: { maxParcelas: 6, juros: "sem_juros" },
    boleto: "analise_credito",
    bonificacaoFrete: true,
  },
});
const normal = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

describe("prazo e parcelas viram pergunta de pagamento (simulador 09/12/2026)", () => {
  it.each([
    "Vocês dão prazo?",
    "vende a prazo?",
    "Tem prazo pra pagar?",
    "aceita prazo de pagamento?",
    "Vocês pegam o dinheiro na hora?",
  ])("'%s' é pagamento", (texto) => {
    expect(prazoPagamentoAgente(normal(texto))).toBe(true);
    expect(temasPoliticaAgente(texto).pagamento).toBe(true);
  });

  it.each(["Qual o prazo de entrega?", "qual prazo pra chegar no Amapá?", "prazo de envio?"])(
    "'%s' não é pagamento",
    (texto) => {
      expect(prazoPagamentoAgente(normal(texto))).toBe(false);
      expect(temasPoliticaAgente(texto).pagamento).toBe(false);
    },
  );

  it.each(["Posso parcelar em 3x?", "dá pra fazer em 4x?", "parcelo no cartão?"])(
    "'%s' é pagamento",
    (texto) => {
      expect(temasPoliticaAgente(texto).pagamento).toBe(true);
    },
  );

  it("'vocês dão prazo?' no meio da triagem recebe Pix e cartão aprovados", () => {
    const conversa = [
      u("Oi, quero revender"),
      a("Como você se chama?"),
      u("Ana"),
      a("Em qual estado você pretende revender?"),
      u("Vocês dão prazo?"),
    ];
    const r = respostaDeterministicaAgente(politica, conversa, {})!;
    expect(r.resposta).toContain("Pix com 4% de desconto");
    expect(r.resposta).toContain("6 vezes, sem juros");
  });

  it("'posso parcelar em 3x?' recebe a regra do cartão", () => {
    const conversa = [
      u("Oi, quero revender"),
      a("Como você se chama?"),
      u("Ana"),
      a("Em qual estado você pretende revender?"),
      u("Posso parcelar em 3x?"),
    ];
    const r = respostaDeterministicaAgente(politica, conversa, {})!;
    expect(r.resposta).toContain("No cartão");
  });
});

describe("resposta do modelo antes da próxima pergunta de triagem", () => {
  const proxima = "Em qual estado você pretende revender?";
  const comPergunta = [
    u("Oi, quero revender"),
    a("Como você se chama?"),
    u("Ana"),
    a("Qual seu estado?"),
    u("Os produtos têm glúten?"),
  ];

  it("mantém a afirmação do modelo e acrescenta a pergunta", () => {
    expect(
      respostaAntesDaSondagemAgente(
        politica,
        comPergunta,
        "Temos opções sem glúten, e a equipe confirma cada produto. Em qual cidade você está?",
        proxima,
      ),
    ).toBe(`Temos opções sem glúten, e a equipe confirma cada produto. ${proxima}`);
  });

  it("sem pergunta do lead, só a pergunta de triagem", () => {
    const semPergunta = [...comPergunta.slice(0, -1), u("Ana Souza")];
    expect(
      respostaAntesDaSondagemAgente(
        politica,
        semPergunta,
        "Prazer, Ana! Temos várias opções.",
        proxima,
      ),
    ).toBe(proxima);
  });

  it("descarta promessa de encaminhar e afirmação curta demais", () => {
    expect(
      respostaAntesDaSondagemAgente(
        politica,
        comPergunta,
        "Vou passar para a equipe comercial.",
        proxima,
      ),
    ).toBe(proxima);
    expect(respostaAntesDaSondagemAgente(politica, comPergunta, "Entendi!", proxima)).toBe(proxima);
  });

  it("não passa do tamanho configurado", () => {
    const longa = "Temos várias opções para você. ".repeat(20);
    expect(respostaAntesDaSondagemAgente({ tamanho: 120 }, comPergunta, longa, proxima)).toBe(
      proxima,
    );
  });

  it("no finalizador, a dúvida respondida pelo modelo sai junto com a triagem", () => {
    const conversa = [
      u("Oi, quero revender a MiMo"),
      a("Como você se chama?"),
      u("Ana"),
      a("Em qual estado você pretende revender?"),
      u("Antes: a MiMo fica em qual cidade?"),
    ];
    const r = finalizarResultadoAgente(
      politica,
      conversa,
      {},
      {
        resposta: "A MiMo fica em Santa Catarina e atende o Brasil todo. Em qual estado você está?",
        dados: {},
        encaminhar: false,
        motivo: "",
        situacao: "revenda",
      },
    );
    expect(r.estado).toBe("agente");
    expect(r.resposta).toMatch(/^A MiMo fica em Santa Catarina e atende o Brasil todo\. \S/);
    expect(r.resposta).not.toContain("Em qual estado você está?");
  });
});

describe("pedido de dados com pergunta pendente", () => {
  it("avisa que a equipe responde a dúvida e continua lido como pergunta pendente", () => {
    const resposta = `${PREFIXO_DADOS_ENCAMINHAMENTO}seu estado. ${DUVIDA_EQUIPE_AGENTE} Pode me informar?`;
    expect(perguntaPendenteAgente([u("tem consignado?"), a(resposta)])).toBe(resposta);
  });
});
