import { describe, expect, it } from "vitest";
import {
  configAgenteSchema,
  configInicialAgente,
  encerramentoRevendaAgente,
  esclarecimentoMarketingAgente,
  memoriaClienteAgente,
  parceriaInfluenciaAgente,
  representacaoAgente,
  respostaAutomaticaAgente,
  respostaContingenciaAgente,
  respostaDeterministicaAgente,
  RESPOSTA_CONSIGNADO_AGENTE,
  CATALOGO_MATERIAL_AGENTE,
  type MensagemAgente,
} from "./mimo-agente";
import { escolhasDuplasAgente } from "./mimo-agente-escolhas";
import {
  FORMULARIO_INFLUENCER_AGENTE,
  FORMULARIO_REPRESENTANTE_AGENTE,
} from "./mimo-agente-formularios";
import {
  PERGUNTA_ASSUNTO_AGENTE as P,
  PERGUNTA_MINIMO_REVENDA_AGENTE as M,
  PERGUNTA_NOME_AGENTE as N,
  PERGUNTA_RAMO_AGENTE as R,
  PERGUNTA_UF_DISTRIBUICAO_AGENTE,
  textoOpcaoAgente,
} from "./mimo-agente-opcoes";
import { sequenciaInicialAgente } from "./mimo-agente-sequencia";

// Real conversations read in the panel on 10/12/2026 (names kept, no phone numbers).
// Synthetic reviewed config: no real company values besides the published R$ 1.500,00 question.
const c = configAgenteSchema.parse({
  ...configInicialAgente,
  conhecimentoRevisado: true,
  varejo: { url: "https://loja.exemplo.com.br/", cupom: "TESTE10", revisado: true },
  politicaComercial: {
    revisada: true,
    regioes: [],
    demais: { minimoCentavos: 150000, frete: "FOB" },
    pix: true,
    pixDescontoPct: 5,
    cartao: { maxParcelas: 12, juros: "com_juros" },
    boleto: "analise_credito",
    bonificacaoFrete: true,
  },
});
const u = (content: string) => ({ role: "user" as const, content });
const a = (content: string) => ({ role: "assistant" as const, content });
const E = "Em qual estado você pretende revender?";
// The worker's deterministic order: two buttons, initial sequence, terminal outcomes, then the flow.
function responder(m: MensagemAgente[]) {
  const d = {};
  return (
    escolhasDuplasAgente(m, d) ??
    sequenciaInicialAgente(m, memoriaClienteAgente(m, d)) ??
    encerramentoRevendaAgente(m, d) ??
    parceriaInfluenciaAgente(m, d) ??
    representacaoAgente(m, d) ??
    esclarecimentoMarketingAgente(m, d) ??
    respostaDeterministicaAgente(c, m, d, false, true)
  );
}
const revenda = (nome: string) => [
  u("Olá! Quero revender as barrinhas MiMo."),
  a(N),
  u(nome),
  a(P),
  u("Quero revender"),
  a(M),
];

describe("consignado dito com outras palavras", () => {
  it.each([
    [
      "Eu queria revender sem ter que pagar de início.... Revender e ter comissão depois",
      revenda("Lorena"),
    ],
    [
      "Mas pegar revender e pagar somente oq eu consegui vender",
      [...revenda("Lorena"), u("Sim, concordo"), a(E), u("Em Alegre ES"), a(R)],
    ],
    [
      "É pra revender Tem que ser vendido esse valor ? E se não conseguir vender o que acontece ?",
      revenda("Grasiele"),
    ],
  ])("%s", (texto, antes) => {
    expect(responder([...antes, u(texto)])?.resposta).toBe(RESPOSTA_CONSIGNADO_AGENTE);
  });

  it.each(["Vou pagar no pix", "Quero vender na minha loja", "pago depois do almoço"])(
    "não é consignado: %s",
    (texto) => {
      expect(responder([...revenda("Ana"), u(texto)])?.resposta).not.toBe(
        RESPOSTA_CONSIGNADO_AGENTE,
      );
    },
  );
});

describe("o que não é nome", () => {
  it("propaganda colada no chat", () => {
    const r = responder([
      u("Olá! Tenho um empório e quero os produtos MiMo."),
      a(N),
      u(
        "Promoção! 12 unidades do clássico sabonete Phebo de 90g por um precinho. Garanta o seu aqui no link! Instagram: https://www.instagram.com/reel/x",
      ),
    ]);
    expect(r?.dados.nome).toBeUndefined();
  });

  it.each(["Farmcia", "Padaria", "Mercado"])("ramo, mesmo com erro de digitação: %s", (texto) => {
    const r = responder([u("Olá! Quero revender as barrinhas MiMo."), a(N), u(texto)]);
    expect(r?.dados.nome).toBeUndefined();
  });

  it.each(["Marcia", "Mariana", "Fabio Castanhal Pa", "Rafael Barros"])(
    "nome de verdade continua: %s",
    (texto) => {
      const r = responder([u("Olá! Quero revender as barrinhas MiMo."), a(N), u(texto)]);
      expect(r?.dados.nome?.valor).toBeTruthy();
    },
  );

  it("resposta automática do WhatsApp Business", () => {
    expect(
      respostaAutomaticaAgente(
        "Agradecemos sua mensagem. Não estamos disponíveis no momento, mas responderemos assim que possível.",
      ),
    ).toBe(true);
    expect(respostaAutomaticaAgente("Esta é uma mensagem automática.")).toBe(true);
    expect(respostaAutomaticaAgente("Obrigada pela mensagem! Quero revender")).toBe(false);
    expect(respostaAutomaticaAgente("Agradecemos o contato")).toBe(false);
  });

  it("o nome que chega depois da resposta automática é lido", () => {
    const r = responder([
      u("Olá! Quero ser distribuidor MiMo no Sudeste."),
      a(N),
      u(
        "Agradecemos sua mensagem. Não estamos disponíveis no momento, mas responderemos assim que possível.\nCris",
      ),
    ]);
    expect(r?.dados.nome?.valor).toBe("Cris");
  });
});

describe("nome com o lugar na mesma mensagem", () => {
  it("'Mauro sou de manaus am' guarda nome e estado e não pergunta o estado de novo", () => {
    const inicio = [
      u("Olá! Quero ser distribuidor MiMo no Nordeste, Centro-Oeste e Norte."),
      a(N),
      u("Mauro sou de manaus am"),
    ];
    const r = responder(inicio);
    expect(r?.dados.nome?.valor).toBe("Mauro");
    expect(r?.dados.cidade_uf?.valor).toBe("manaus am");
    const depois = responder([...inicio, a(P), u("Quero distribuir")]);
    expect(depois?.resposta).not.toBe(PERGUNTA_UF_DISTRIBUICAO_AGENTE);
  });

  it("'Ana sou de Diadema' guarda o nome, mas a cidade sozinha não vira estado (owner 10/12/2026)", () => {
    const r = responder([
      u("Olá! Quero revender as barrinhas MiMo."),
      a(N),
      u("Ana sou de Diadema"),
    ]);
    expect(r?.dados.nome?.valor).toBe("Ana");
    expect(r?.dados.cidade_uf).toBeUndefined();
  });
});

// Owner 10/12/2026: the state is asked, never deduced from the city (the IBGE city list was removed).
describe("a cidade não define o estado", () => {
  it.each(["Feira de Santana", "Belem", "Diadema", "Cidade Cotia", "Campo Grande", "imperatriz", "Santa Rita"])(
    "%s: pergunta o estado de novo citando a cidade",
    (texto) => {
      const m = [...revenda("Aline"), u("Sim, concordo"), a(E), u(texto)];
      const r = responder(m);
      expect(r?.dados.cidade_uf).toBeUndefined();
      expect(r?.resposta).not.toBe(R);
      // The worker's review replaces the repeated question with this clarification.
      expect(respostaContingenciaAgente(c, m, {}).resposta).toMatch(/^Não identifiquei o estado de .+\. Pode me dizer a sigla do estado\?$/);
    },
  );

  it("com a sigla, segue para o ramo", () => {
    const r = responder([...revenda("Aline"), u("Sim, concordo"), a(E), u("Feira de Santana BA")]);
    expect(r?.dados.cidade_uf?.valor).toBe("Feira de Santana BA");
    expect(r?.resposta).toBe(R);
  });
});

describe("outros casos reais", () => {
  it("'divulgar nas minhas redes' recebe o formulário de influenciador", () => {
    const r = responder([
      u("Olá! Tenho um empório e quero os produtos MiMo."),
      a(N),
      u("Boa tarde"),
      a(M),
      u("Gostaria de fazer a divulgação dos produtos MIMO nas minhas redes sociais."),
    ]);
    expect(r?.resposta).toBe(FORMULARIO_INFLUENCER_AGENTE);
  });

  it("divulgar para vender continua na revenda", () => {
    const r = responder([
      ...revenda("Ana"),
      u("vou divulgar nas minhas redes sociais para vender"),
    ]);
    expect(r?.resposta).not.toBe(FORMULARIO_INFLUENCER_AGENTE);
  });

  it("'Gostaria de ter o catalago' recebe o catálogo", () => {
    const r = responder([
      u("Olá! Quero ser distribuidor MiMo no Nordeste, Centro-Oeste e Norte."),
      a(N),
      u("Bartolomeu"),
      a(P),
      u("Quero revender"),
      a(M),
      u("Gostaria de ter o catalago"),
    ]);
    expect(r?.resposta).toBe(CATALOGO_MATERIAL_AGENTE);
  });

  it.each(["Dxa quieto\nDesisti", "Desisti", "deixa pra lá, desisti"])(
    "'%s' encerra sem insistir",
    (texto) => {
      const r = responder([...revenda("Francineli"), u("Sim, concordo"), a(E), u(texto)]);
      expect(r?.estado).toBe("pausada");
      expect(r?.motivo).toBe("falta_interesse");
    },
  );

  it("'Consumo próprio' depois do formulário de representante recebe o site", () => {
    const r = responder([
      u("Olá! Quero ser distribuidor MiMo no Nordeste, Centro-Oeste e Norte."),
      a(N),
      u("Ilsa"),
      a(P),
      u("Quero ser representante"),
      a(FORMULARIO_REPRESENTANTE_AGENTE),
      u("Consumo próprio"),
    ]);
    expect(r?.resposta).toContain("https://loja.exemplo.com.br/");
  });

  it("revender e depois distribuir segue como distribuidor", () => {
    const r = responder([
      ...revenda("Rafael Barros"),
      u("Quero distribuir"),
      a(P),
      u("Quero distribuir"),
    ]);
    expect(r?.resposta).toBe(PERGUNTA_UF_DISTRIBUICAO_AGENTE);
  });
});

describe("botão de ramo para pessoa física", () => {
  it("o botão envia \"Revendo por conta própria\" e o agente aceita como ramo", () => {
    expect(textoOpcaoAgente("mimo_ramo_pessoa_fisica")).toBe("Revendo por conta própria");
    const m = [...revenda("Lorena"), u("Sim, concordo"), a(E), u("SP"), a(R), u("Revendo por conta própria")];
    expect(responder(m)).toMatchObject({
      encaminhar: true,
      dados: { estabelecimento: { valor: "Revendo por conta própria" } },
    });
  });
});

describe("boleto (aprovado pelo responsável em 10/12/2026)", () => {
  const BOLETO = "Aceitamos boleto sim! O pagamento no boleto passa por uma análise de crédito do nosso financeiro.";
  it.each(["Vocês aceitam boleto?", "Pode ser no boleto?", "paga no boleto ou só pix?"])("%s", (texto) => {
    expect(responder([...revenda("Lorena"), u(texto)])).toMatchObject({ resposta: BOLETO, estado: "agente", motivo: "" });
  });
  it("boleto já emitido continua indo para a equipe", () => {
    expect(responder([...revenda("Lorena"), u("Não recebi o boleto do meu pedido")])?.resposta).not.toBe(BOLETO);
  });
});

describe("venda online e marketplace (aprovado pelo responsável em 10/12/2026)", () => {
  const ONLINE = "Pode sim! Você pode revender os produtos MiMo pela internet, inclusive em marketplaces.";
  it.each([
    "Posso revender pela internet?",
    "Posso vender no Mercado Livre?",
    "Dá pra vender na Shopee?",
    "Vocês deixam vender em marketplace?",
    "Eu vendo pela internet, pode?",
  ])("%s", (texto) => {
    expect(responder([...revenda("Lorena"), u(texto)])).toMatchObject({ resposta: ONLINE, estado: "agente", motivo: "" });
  });
  it("vocês vendem pela internet? é pergunta de quem quer comprar, não de quem revende", () => {
    expect(responder([...revenda("Lorena"), u("Vocês vendem pela internet?")])?.resposta).not.toBe(ONLINE);
  });
  it.each(["Vendo pela internet", "Online"])("\"%s\" na pergunta do ramo vale como ramo", (texto) => {
    const m = [...revenda("Lorena"), u("Sim, concordo"), a(E), u("SP"), a(R), u(texto)];
    expect(responder(m)).toMatchObject({ encaminhar: true, dados: { estabelecimento: { valor: texto } } });
  });
});
