import { expect, it } from "vitest";
import { configInicialAgente, finalizarResultadoAgente, motivoObrigatorioAgente, type MensagemAgente } from "./mimo-agente";
import { PERGUNTA_RAMO_AGENTE } from "./mimo-agente-opcoes";

const rascunho = { resposta: "Posso ajudar.", dados: {}, encaminhar: false, motivo: "" };
const pedido: MensagemAgente = { role: "user", content: "Qual o frete?" };
const dados = {
  nome: { valor: "Ana", evidencia: "Sou Ana" },
  cidade_uf: { valor: "SP", evidencia: "sou de SP" },
  estabelecimento: { valor: "mercado", evidencia: "tenho um mercado" },
};

it("mantém a conversa com o agente até obter os três dados", () => {
  const primeiro = finalizarResultadoAgente(configInicialAgente, [pedido], {}, rascunho);
  expect(primeiro).toMatchObject({ estado: "agente", encaminhar: false });
  expect(primeiro.resposta).toMatch(/nome.*estado.*ramo/);

  const mensagens: MensagemAgente[] = [
    pedido,
    { role: "assistant", content: primeiro.resposta },
    { role: "user", content: "Sou Ana, sou de SP e tenho um mercado." },
  ];
  const completo = finalizarResultadoAgente(configInicialAgente, mensagens, {}, { ...rascunho, dados });
  expect(completo).toMatchObject({ estado: "humano", encaminhar: true, dados });
});

it("aproveita nome e ramo e pede um estado quando só há cidade", () => {
  const resultado = finalizarResultadoAgente(configInicialAgente, [pedido], {
    ...dados,
    cidade_uf: { valor: "Campinas", evidencia: "Moro em Campinas" },
  }, rascunho);
  expect(resultado).toMatchObject({ estado: "agente", encaminhar: false });
  expect(resultado.resposta).toContain("seu estado");
  expect(resultado.resposta).not.toMatch(/nome|ramo/);
});

it("pedido de pessoa encaminha na hora e o resumo diz o que falta (#81)", () => {
  const resultado = finalizarResultadoAgente(configInicialAgente, [
    { role: "user", content: "Quero falar com um atendente." },
  ], { nome: dados.nome }, rascunho);
  expect(resultado).toMatchObject({ estado: "humano", encaminhar: true, motivo: "atendimento_humano" });
  expect(resultado.resposta).toContain("Vou encaminhar");
  expect(resultado.resumo).toContain("Faltou coletar: estado e ramo de atuação.");
});

it("recusa depois do pedido dos dados encaminha sem travar e mantém a interrupção disponível", () => {
  const primeiro = finalizarResultadoAgente(configInicialAgente, [pedido], {}, rascunho);
  const recusa = finalizarResultadoAgente(configInicialAgente, [
    pedido,
    { role: "assistant", content: primeiro.resposta },
    { role: "user", content: "Prefiro não informar." },
  ], {}, rascunho);
  expect(recusa).toMatchObject({ estado: "humano", encaminhar: true });
  expect(recusa.resumo).toContain("Faltou coletar: nome, estado e ramo de atuação.");
  const parar = finalizarResultadoAgente(configInicialAgente, [
    { role: "user", content: "Pare de me enviar mensagens." },
  ], {}, rascunho);
  expect(parar.estado).toBe("bloqueada");
});

it("não grava uma pergunta do cliente como ramo de atuação", () => {
  const pergunta = "De que cidade vocês são";
  const resultado = finalizarResultadoAgente(configInicialAgente, [
    { role: "user", content: pergunta },
  ], {
    nome: dados.nome,
    cidade_uf: dados.cidade_uf,
    revenda: { valor: "Revenda", evidencia: "Revenda" },
    minimo_revenda: { valor: "Aceitou o pedido mínimo de R$ 1.500,00", evidencia: "Sim" },
  }, {
    resposta: "Somos de São Paulo.",
    dados: { estabelecimento: { valor: pergunta, evidencia: pergunta } },
    encaminhar: false,
    motivo: "",
  });

  expect(resultado.dados.estabelecimento).toBeUndefined();
  expect(resultado).toMatchObject({ estado: "agente", encaminhar: false });
  // The branch question in its current wording (edited in the knowledge vault) or the example question.
  expect([PERGUNTA_RAMO_AGENTE, "tipo de produto ou serviço"].some((p) => resultado.resposta.includes(p))).toBe(true);
});

// #81, three independent reviews: accumulated intent matrix, run on the detector and on the real finalizer
// with the model's draft both without and with a handoff request. Rule: the last intent marker before the
// person decides; a negation ("não", "nem", "sem", "nunca", "jamais") negates the request, a request verb
// negates it only right after a negation; clauses split on punctuation, "mas" and "porém", never on "e".
const modeloEncaminha = { resposta: "Vou encaminhar sua conversa para a equipe.", dados: {}, encaminhar: true, motivo: "atendimento_humano" };
const saidasDoModelo = [rascunho, modeloEncaminha];

const negacoes = [
  // simple negations (1st review)
  "Não quero falar com um vendedor, só saber o frete.",
  "Não preciso falar com uma pessoa, pode continuar.",
  "Prefiro não falar com um atendente, me diga o frete.",
  "Nem precisa chamar um atendente, quero saber o frete",
  "Não quero falar com vendedor e quero saber o frete",
  // negation inside the request (3rd review)
  "Quero comprar sem falar com um vendedor.",
  "Pode me informar o frete sem falar com vendedor?",
  // accented verb "é" (3rd review)
  "Não é necessário falar com um vendedor, só me explique o frete.",
  // own controls of the rule
  "Gostaria de fazer o pedido sem precisar falar com atendente",
  "Nunca quero falar com vendedor, prefiro por aqui",
  "Não é preciso chamar um humano",
  // mention without a request
  "Meu vendedor não respondeu. Qual é o frete?",
  // every person named refused, in either order (4th review)
  "Não quero falar com vendedor nem com atendente",
  "Nem com um vendedor nem com um atendente, só quero o frete",
  "Sou pessoa física e quero saber o frete",
];
it.each(negacoes)("negação ou menção mantém a coleta com o agente: %s", (content) => {
  expect(motivoObrigatorioAgente(content)).not.toBe("atendimento_humano");
  for (const bruto of saidasDoModelo) {
    const resultado = finalizarResultadoAgente(configInicialAgente, [{ role: "user", content }], {}, bruto);
    expect(resultado).toMatchObject({ estado: "agente", encaminhar: false });
  }
});

const pedidos = [
  // isolated
  "Quero falar com uma pessoa",
  "Pode me passar para um vendedor?",
  "atendente",
  // mixed affirmatives (2nd review)
  "Não tenho cadastro e preciso falar com uma pessoa.",
  "Sem cadastro posso falar com um vendedor?",
  "Não consigo comprar e quero falar com um vendedor.",
  "Não entendi o site, mas quero falar com um atendente",
  "Não quero esperar e quero falar com uma pessoa",
  // usual punctuation and coordinators
  "Não, quero falar com um atendente",
  "Não entendi o catálogo; posso conversar com alguém?",
  "Ainda não comprei, porém gostaria de falar com um atendente.",
  "Não quero ajuda automática. Quero falar com uma pessoa.",
  "Não sei o preço, preciso falar com um vendedor.",
  // own controls of the rule
  "Não é necessário esperar, quero falar com um vendedor",
  "Não quero falar com o robô e preciso de um vendedor",
  // another person refused in the same clause (4th review)
  "Quero falar com um atendente e não com um vendedor.",
  "Quero falar com um gerente e não com vendedor.",
  "Não com um vendedor, quero falar com um atendente",
  "Quero falar com uma pessoa, não com robô nem vendedor",
  // recusa parcial: “e sim” reinicia a intenção afirmativa para o segundo alvo
  "Não quero falar com vendedor e sim com um atendente.",
  "Não quero falar com vendedor e sim com um gerente.",
];
const contrastesSemPedido = [
  "Não sou vendedor e sim gerente.",
  "Meu irmão não é vendedor e sim um gerente.",
  "Meu cargo não é vendedor, mas sim consultor.",
  'Não quero que a resposta seja "e sim com um atendente".',
  "Quero saber o horário de atendimento. Não sou vendedor e sim gerente.",
  "Quero falar sobre produtos. Meu irmão não é vendedor e sim um gerente.",
  'Não quero falar a frase "e sim com um atendente".',
];
it.each(contrastesSemPedido)("contraste sem pedido de atendimento mantém a coleta: %s", (content) => {
  expect(motivoObrigatorioAgente(content)).not.toBe("atendimento_humano");
  for (const bruto of saidasDoModelo) {
    expect(finalizarResultadoAgente(configInicialAgente, [{ role: "user", content }], {}, bruto)).toMatchObject({ estado: "agente", encaminhar: false });
  }
});
it("imperativo abreviado de atendimento encaminha", () => {
  expect(motivoObrigatorioAgente("Me passa pra um atendente e não vendedor")).toBe("atendimento_humano");
});
it.each(pedidos)("pedido afirmativo de pessoa encaminha na hora e avisa o que falta: %s", (content) => {
  expect(motivoObrigatorioAgente(content)).toBe("atendimento_humano");
  for (const bruto of saidasDoModelo) {
    const resultado = finalizarResultadoAgente(configInicialAgente, [{ role: "user", content }], {}, bruto);
    expect(resultado).toMatchObject({ estado: "humano", encaminhar: true, motivo: "atendimento_humano" });
    expect(resultado.resumo).toContain("Faltou coletar: nome, estado e ramo de atuação.");
  }
});

it("recusa respondendo à coleta encaminha com o que falta, com e sem o modelo encaminhando", () => {
  const primeiro = finalizarResultadoAgente(configInicialAgente, [pedido], {}, rascunho);
  for (const bruto of saidasDoModelo) {
    const resultado = finalizarResultadoAgente(configInicialAgente, [
      pedido, { role: "assistant", content: primeiro.resposta }, { role: "user", content: "Não quero informar." },
    ], {}, bruto);
    expect(resultado).toMatchObject({ estado: "humano", encaminhar: true });
    expect(resultado.resumo).toContain("Faltou coletar: nome, estado e ramo de atuação.");
  }
});

it("recusa sem pergunta de dados antes não dispensa a coleta, com e sem o modelo encaminhando", () => {
  for (const bruto of saidasDoModelo) {
    const resultado = finalizarResultadoAgente(configInicialAgente, [
      { role: "assistant", content: "Olá! Sou a assistente virtual da MiMo." },
      { role: "user", content: "Prefiro não informar." },
    ], {}, bruto);
    expect(resultado).toMatchObject({ estado: "agente", encaminhar: false });
  }
});
