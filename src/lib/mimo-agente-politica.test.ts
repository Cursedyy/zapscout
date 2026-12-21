import { describe, expect, it, vi } from "vitest";
import {
  configAgenteSchema,
  configInicialAgente,
  finalizarResultadoAgente,
  motivoObrigatorioAgente,
  promptAgente,
  respostaDeterministicaAgente,
  PERGUNTA_SUPORTE_AGENTE,
} from "./mimo-agente";
import {
  PERGUNTA_ESTADO_POLITICA,
  perguntaEstadoPoliticaAgente,
  politicaComercialAgenteSchema,
  respostaPoliticaAgente,
} from "./mimo-agente-politica";
const gateway = vi.hoisted(() => vi.fn());
vi.mock("./mimo-agente-ia.server", () => ({ chamarIAAgente: gateway }));
import { gerarRespostaAgente } from "./mimo-agente-modelo.server";
// Synthetic conditions: no real company prices, pilot phones or commercial documents.
const politica = {
  revisada: true,
  regioes: [{ ufs: ["ES"], minimoCentavos: 23000, frete: "CIF" as const }],
  demais: { minimoCentavos: 76000, frete: "FOB" as const },
  pix: true,
  cartao: { maxParcelas: 7, juros: "com_juros" as const },
  boleto: "analise_credito" as const,
  bonificacaoFrete: true,
};
const c = configAgenteSchema.parse({
  ...configInicialAgente,
  conhecimentoRevisado: true,
  politicaComercial: politica,
});
const msgs = (content: string) => [{ role: "user" as const, content }];
const responder = (content: string) => respostaDeterministicaAgente(c, msgs(content), {});

describe("política comercial revisada", () => {
  it("exige revisão do conhecimento e da política", () => {
    for (const cfg of [
      configInicialAgente,
      { ...c, conhecimentoRevisado: false },
      { ...c, politicaComercial: { ...politica, revisada: false } },
    ]) {
      expect(
        respostaDeterministicaAgente(cfg, msgs("Qual o mínimo e o frete no ES?"), {})?.motivo,
      ).toBe("condicao_comercial");
    }
  });
  it("responde por estado explícito sem consultar o modelo", async () => {
    gateway.mockClear();
    const r = await gerarRespostaAgente(
      c,
      msgs("Sou do Espírito Santo. Qual o mínimo e o frete?"),
      {},
    );
    expect(r.resposta).toMatch(/R\$\s230,00/);
    expect(r.resposta).toContain("O frete já está incluído (CIF).");
    expect(r.estado).toBe("agente");
    expect(gateway).not.toHaveBeenCalled();
  });
  it("usa a regra das demais localidades", () => {
    const r = responder("Qual o pedido mínimo e o frete para MG?");
    expect(r?.resposta).toMatch(/R\$\s760,00/);
    expect(r?.resposta).toContain("O frete fica por sua conta (FOB).");
  });
  it.each([
    "Qual o mínimo para Vitória?",
    "Sou parceiro Exemplo. Qual o frete?",
    "Meu DDD é 27. Qual o mínimo?",
    "Qual o mínimo para revenda?",
  ])("não infere estado: %s", (texto) =>
    expect(perguntaEstadoPoliticaAgente(responder(texto)?.resposta)).toBe(true),
  );
  it("retoma mínimo e frete depois da pergunta de estado", () => {
    const r = respostaDeterministicaAgente(
      c,
      [
        ...msgs("Qual o frete?"),
        { role: "assistant", content: PERGUNTA_ESTADO_POLITICA },
        { role: "user", content: "ES" },
      ],
      {},
    );
    expect(r?.resposta).toMatch(/R\$\s230,00/);
    expect(r?.resposta).toContain("CIF");
  });
  it.each([
    "Não sou de ES. Qual o frete?",
    "Qual o frete em ES ou MG?",
    "Se eu fosse de ES, qual o mínimo?",
  ])("pede esclarecimento em localização ambígua: %s", (texto) =>
    expect(perguntaEstadoPoliticaAgente(responder(texto)?.resposta)).toBe(true),
  );
  it("respeita o último estado explícito informado", () => {
    const r = respostaDeterministicaAgente(
      c,
      [
        ...msgs("Sou do ES"),
        { role: "assistant", content: "Qual sua dúvida?" },
        { role: "user", content: "Agora a entrega é em MG. Qual o frete?" },
      ],
      {},
    );
    expect(r?.resposta).toContain("FOB");
  });
  it("mantém juros aprovados, sem inventar taxa", () => {
    const r = responder("Quais são as formas de pagamento?");
    expect(r?.resposta).toContain("Pix");
    expect(r?.resposta).toContain("até 7 vezes");
    expect(r?.resposta).toContain("com juros");
    expect(r?.resposta).not.toMatch(/boleto|análise de crédito/i);
    expect(r?.resposta).not.toContain("%");
  });
  it("menciona bonificação somente quando solicitada e em FOB", () => {
    expect(responder("Sou de MG. Vocês oferecem frete grátis?")?.resposta).toContain(
      "bonificação no frete",
    );
    expect(responder("Sou de MG. Qual o frete?")?.resposta).not.toContain("bonificação no frete");
    expect(responder("Sou do ES. Tem frete grátis?")?.resposta).not.toContain(
      "bonificação no frete",
    );
    expect(responder("Sou de MG. Vocês oferecem frete grátis?")?.resposta).toContain(
      "sem garantia de cobrir todo o custo",
    );
  });
  it.each([
    "Qual o preço do produto?",
    "Me dá desconto no pedido?",
    "Posso comprar abaixo do mínimo?",
    "Qual a taxa de juros do cartão?",
    "Quanto fica o valor da parcela?",
  ])("encaminha cotação e negociação: %s", (texto) =>
    expect(responder(texto)?.estado).toBe("agente"),
  );
  it("não aceita condições inventadas pelo modelo", () => {
    for (const resposta of [
      "Custa 999 reais.",
      "São 4 vezes sem juros.",
      "O frete é grátis.",
      "Aceitamos cartão.",
    ])
      expect(() =>
        finalizarResultadoAgente(
          c,
          msgs("Olá"),
          {},
          { resposta, dados: {}, encaminhar: false, motivo: "" },
        ),
      ).toThrow("agente_resposta_nao_aprovada");
  });
  it("não corta avisos financeiros no meio da frase", () => {
    const r = respostaDeterministicaAgente(
      { ...c, tamanho: 80 },
      msgs("Quais as formas de pagamento?"),
      {},
    );
    expect(r?.resposta.length).toBeLessThanOrEqual(80);
    expect(r?.resposta).not.toMatch(/Cartão.*até.*vezes,$/);
  });
  it("valida UF e não admite regiões sobrepostas", () => {
    expect(
      politicaComercialAgenteSchema.safeParse({
        ...politica,
        regioes: [{ ...politica.regioes[0], ufs: ["ZZ"] }],
      }).success,
    ).toBe(false);
    expect(
      politicaComercialAgenteSchema.safeParse({
        ...politica,
        regioes: [politica.regioes[0], politica.regioes[0]],
      }).success,
    ).toBe(false);
  });
});
describe("contexto e encaminhamento", () => {
  it("coleta quatro dados sem exigir empresa ou responsável por compras", () =>
    expect(configInicialAgente.campos).toEqual([
      "nome",
      "cidade_uf",
      "estabelecimento",
      "revenda",
    ]));
  // Owner 21/12/2026: who sells nothing today gets the site and the representative form, no qualification.
  it("quem ainda vai começar e não tem empresa sai do perfil na hora", () =>
    expect(
      responder("Sou pessoa física, não tenho empresa nem CNPJ e quero começar a revender")?.resposta,
    ).toMatch(/^Entendi! Hoje a revenda MiMo é para quem já tem um negócio/));
  it("pessoa física que já revende segue como revenda", () =>
    expect(responder("Sou pessoa física e revendo cosméticos para clientes")?.resposta ?? "").not.toMatch(/^Entendi! Hoje a revenda/));
  it("encaminha consumo próprio sem exigir qualificação", () => {
    const r = responder("Quero comprar para mim");
    expect(r?.motivo).toBe("consumo_proprio");
    expect(r?.resumo).toContain("Assunto: consumo");
  });
  it("identifica brevemente o suporte e encaminha na resposta seguinte", () => {
    expect(responder("Preciso de suporte")?.resposta).toBe(PERGUNTA_SUPORTE_AGENTE);
    const r = respostaDeterministicaAgente(
      c,
      [
        ...msgs("Preciso de suporte"),
        { role: "assistant", content: PERGUNTA_SUPORTE_AGENTE },
        { role: "user", content: "Veio quebrado" },
      ],
      {},
    );
    expect(r?.motivo).toBe("suporte");
    // Support goes straight to the team (owner's decision 09/12/2026).
    expect(r?.estado).toBe("humano");
  });
  it("encaminha suporte já explicado sem perguntar novamente", () =>
    expect(responder("Meu pedido não chegou")?.motivo).toBe("suporte"));
  it("aceita recusa de dados sem insistir", () =>
    expect(responder("Prefiro não informar meu nome")?.motivo).toBe("recusa_dados"));
  it("parada e pedido de humano prevalecem sobre a política", () => {
    expect(responder("Não quero mais mensagens, qual o frete?")?.estado).toBe("bloqueada");
    expect(responder("Quero falar com uma pessoa sobre o mínimo")?.motivo).toBe(
      "atendimento_humano",
    );
  });
  it("não interpreta alergênicos ou inventa especificação de produto", () =>
    expect(responder("Tem glúten ou leite?")?.motivo).toBe("duvida_produto"));
  it("não manda números internos ou IDs de materiais ao modelo", () => {
    const p = promptAgente(
      { ...c, pilotos: ["5511999990001"], materiais: ["10000000-0000-4000-8000-000000000001"] },
      {},
    );
    expect(p).not.toContain("5511999990001");
    expect(p).not.toContain("10000000-0000-4000-8000-000000000001");
    expect(p).toContain("CONSUMO PRÓPRIO");
    expect(p).toContain("não exija CNPJ");
  });
});

it("mantém o estado informado quando a alternativa é sobre pagamento", () => {
  expect(responder("Sou do ES. Posso pagar por Pix ou cartão? Qual o mínimo?")?.resposta).toMatch(
    /R\$\s230,00/,
  );
});
it("encaminha quando a forma solicitada não está aprovada", () => {
  const r = respostaDeterministicaAgente(
    { ...c, politicaComercial: { ...politica, pix: false } },
    msgs("Aceita Pix?"),
    {},
  );
  expect(r?.motivo).toBe("condicao_comercial");
});
it("não confunde venda online com o ramo de atuação", () => {
  const texto = "Sou Pessoa Exemplo, em MG, vendo online e quero conhecer os produtos";
  const dados = {
    nome: { valor: "Pessoa Exemplo", evidencia: "Sou Pessoa Exemplo" },
    cidade_uf: { valor: "MG", evidencia: "em MG" },
    estabelecimento: { valor: "vendo online", evidencia: "vendo online" },
    revenda: { valor: "conhecer os produtos", evidencia: "quero conhecer os produtos" },
  };
  expect(
    finalizarResultadoAgente(
      c,
      msgs(texto),
      {},
      { resposta: "Obrigado pelas informações.", dados, encaminhar: false, motivo: "" },
    ).motivo,
  ).toBe("");
});

it("não confunde palavras comuns com siglas de estado", () => {
  expect(
    perguntaEstadoPoliticaAgente(responder("Gostaria de saber se tem frete para se tornar revendedor")?.resposta),
  ).toBe(true);
});
it("aceita UF minúscula em resposta direta ou endereço explícito", () => {
  expect(responder("moro no es, qual o mínimo?")?.resposta).toContain("CIF");
});
it("não confunde Mato Grosso do Sul com Mato Grosso", () => {
  expect(responder("Sou de Mato Grosso do Sul. Qual o mínimo?")?.resposta).toContain("Para MS");
});

it("não confunde pedido de revenda como pessoa física com pedido de humano", () => {
  expect(responder("Quero começar a revender como pessoa física")).toMatchObject({ estado: "agente", encaminhar: false });
});

it("preserva a ressalva da bonificação inteira mesmo com pouco espaço", () => {
  const r = respostaDeterministicaAgente(
    { ...c, tamanho: 140 },
    msgs("Sou de MG. Qual o mínimo e tem frete grátis?"),
    {},
  );
  expect(r?.resposta.length).toBeLessThanOrEqual(140);
  expect(r?.resposta).toContain("FOB");
  expect(r?.resposta).not.toContain("bonificação");
});
it("mantém parcelamento sem juros somente quando aprovado", () => {
  const r = respostaDeterministicaAgente(
    { ...c, politicaComercial: { ...politica, cartao: { maxParcelas: 3, juros: "sem_juros" } } },
    msgs("Aceita cartão?"),
    {},
  );
  expect(r?.resposta).toContain("até 3 vezes, sem juros");
});
it("orienta conversa natural sem fingir ser humano", () => {
  const p = promptAgente(c, {});
  expect(p).toContain("apresentações repetidas");
  expect(p).toContain("não finja ser humano");
});

it("mantém Pix e cartão nas formas aprovadas e reserva boleto ao comercial", () => {
  const config = { ...configInicialAgente, conhecimentoRevisado: true, politicaComercial: politica };
  const respostaGeral = respostaPoliticaAgente(config, [{ role: "user", content: "Quais formas de pagamento?" }]);
  expect(respostaGeral).toContain("Pix");
  expect(respostaGeral).toContain("cartão");
  expect(respostaGeral).not.toMatch(/boleto/i);
  const mensagens = [{ role: "user" as const, content: "Aceita boleto?" }];
  expect(respostaPoliticaAgente(config, mensagens)).toBeNull();
  expect(motivoObrigatorioAgente("Aceita boleto?", config)).toBe("boleto_comercial");
});

describe("condições de pagamento de 03/12/2026 (Pix com desconto e cartão sem juros até 3x)", () => {
  // Synthetic: mirrors the published shape (12x com juros), with the new optional fields.
  const antiga = { ...politica, cartao: { maxParcelas: 12, juros: "com_juros" as const } };
  const nova = {
    ...antiga,
    pixDescontoPct: 5,
    cartao: { maxParcelas: 12, juros: "com_juros" as const, semJurosAte: 3 },
  };
  const cfg = (p: typeof antiga | typeof nova) =>
    configAgenteSchema.parse({ ...configInicialAgente, conhecimentoRevisado: true, politicaComercial: p });
  const resp = (p: typeof antiga | typeof nova, texto: string) =>
    respostaDeterministicaAgente(cfg(p), msgs(texto), {});

  it("config antigo, sem os campos novos, continua válido e gera o texto antigo", () => {
    expect(politicaComercialAgenteSchema.safeParse(antiga).success).toBe(true);
    expect(resp(antiga, "Quais as formas de pagamento?")?.resposta).toBe(
      "Você pode pagar por Pix. No cartão, dá para parcelar em até 12 vezes, com juros; a equipe confirma as taxas com você.",
    );
  });
  it("config novo gera o texto novo, com valores só do config", () => {
    expect(resp(nova, "Quais as formas de pagamento?")?.resposta).toBe(
      "Você pode pagar por Pix com 5% de desconto. No cartão, dá para parcelar em até 3x sem juros; de 4x a 12x, com juros, e a equipe confirma as taxas com você.",
    );
    expect(resp({ ...nova, pixDescontoPct: 7 }, "Aceita Pix?")?.resposta).toBe(
      "Você pode pagar por Pix com 7% de desconto.",
    );
  });
  it("valida as faixas dos campos novos", () => {
    expect(politicaComercialAgenteSchema.safeParse({ ...nova, pixDescontoPct: 21 }).success).toBe(false);
    expect(
      politicaComercialAgenteSchema.safeParse({ ...nova, cartao: { ...nova.cartao, semJurosAte: 13 } }).success,
    ).toBe(false);
  });
  it("faixa sem juros que cobre todas as parcelas vira 'sem juros'", () => {
    const tudo = { ...nova, cartao: { maxParcelas: 3, juros: "com_juros" as const, semJurosAte: 3 } };
    expect(resp(tudo, "Aceita cartão?")?.resposta).toBe("No cartão, dá para parcelar em até 3 vezes, sem juros.");
  });
  it("responde 'tem desconto no Pix?' só quando o desconto foi aprovado", () => {
    expect(resp(nova, "Tem desconto no Pix?")?.resposta).toBe("Você pode pagar por Pix com 5% de desconto.");
    expect(resp(antiga, "Tem desconto no Pix?")?.motivo).toBe("condicao_comercial");
    expect(resp(nova, "Dá mais desconto no Pix?")?.motivo).toBe("condicao_comercial");
  });
  it("o modelo não pode inventar o desconto do Pix nem a faixa sem juros", () => {
    for (const resposta of ["Pagando no Pix você tem 5% de desconto.", "Até 3x sem juros no cartão."])
      expect(() =>
        finalizarResultadoAgente(cfg(nova), msgs("Olá"), {}, { resposta, dados: {}, encaminhar: false, motivo: "" }),
      ).toThrow("agente_resposta_nao_aprovada");
  });
  it("o modelo não recebe a política e é proibido de gerar descontos", () => {
    const prompt = promptAgente(cfg(nova), {});
    expect(prompt).not.toContain("pixDescontoPct");
    expect(prompt).toContain("Nunca gere valores, taxas, parcelas, descontos");
  });
});
