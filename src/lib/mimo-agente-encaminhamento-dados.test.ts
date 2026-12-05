import { expect, it } from "vitest";
import { configInicialAgente, finalizarResultadoAgente, motivoObrigatorioAgente, type MensagemAgente } from "./mimo-agente";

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
  expect(resultado.resposta).toMatch(/ramo de atuação|tipo de produto ou serviço/i);
});

// #81 review P2-2: a negated or passing mention of a person never skips the handoff data.
it.each([
  "Não quero falar com um vendedor, só saber o frete.",
  "Não preciso falar com uma pessoa, pode continuar.",
  "Nem precisa chamar um atendente, quero saber o frete",
])("menção negada a pessoa não dispensa a coleta: %s", (content) => {
  expect(motivoObrigatorioAgente(content)).not.toBe("atendimento_humano");
  const resultado = finalizarResultadoAgente(configInicialAgente, [{ role: "user", content }], {}, rascunho);
  expect(resultado).toMatchObject({ estado: "agente", encaminhar: false });
});

it.each([
  "Quero falar com uma pessoa",
  "Não, quero falar com um atendente",
  "Não sei explicar, mas quero falar com alguém",
  "Pode me passar para um vendedor?",
])("pedido afirmativo de pessoa continua encaminhando: %s", (content) => {
  expect(motivoObrigatorioAgente(content)).toBe("atendimento_humano");
});

it("recusa sem pergunta de dados antes não dispensa a coleta", () => {
  const resultado = finalizarResultadoAgente(configInicialAgente, [
    { role: "assistant", content: "Olá! Sou a assistente virtual da MiMo." },
    { role: "user", content: "Prefiro não informar." },
  ], {}, rascunho);
  expect(resultado).toMatchObject({ estado: "agente", encaminhar: false });
});

// #81 second review: a negation of another subject never holds back an affirmative request.
const modeloEncaminha = { resposta: "Vou encaminhar sua conversa para a equipe.", dados: {}, encaminhar: true, motivo: "atendimento_humano" };
const afirmativosMistos = [
  "Não tenho cadastro e preciso falar com uma pessoa.",
  "Sem cadastro posso falar com um vendedor?",
  "Não consigo comprar e quero falar com um vendedor.",
  "Não entendi o site, mas quero falar com um atendente",
  "Não quero esperar e quero falar com uma pessoa",
];
it.each(afirmativosMistos)("pedido afirmativo com negação de outro assunto encaminha: %s", (content) => {
  expect(motivoObrigatorioAgente(content)).toBe("atendimento_humano");
  for (const bruto of [rascunho, modeloEncaminha]) {
    const resultado = finalizarResultadoAgente(configInicialAgente, [{ role: "user", content }], {}, bruto);
    expect(resultado).toMatchObject({ estado: "humano", encaminhar: true, motivo: "atendimento_humano" });
    expect(resultado.resumo).toContain("Faltou coletar: nome, estado e ramo de atuação.");
  }
});

it.each([
  "Não quero falar com um vendedor, só saber o frete.",
  "Não preciso falar com uma pessoa, pode continuar.",
  "Prefiro não falar com um atendente, me diga o frete",
  "Não quero falar com vendedor e quero saber o frete",
])("negação do próprio pedido segura a coleta mesmo se o modelo pedir encaminhamento: %s", (content) => {
  expect(motivoObrigatorioAgente(content)).not.toBe("atendimento_humano");
  const resultado = finalizarResultadoAgente(configInicialAgente, [{ role: "user", content }], {}, modeloEncaminha);
  expect(resultado).toMatchObject({ estado: "agente", encaminhar: false });
});

it("recusa contextual encaminha também quando o modelo já pede encaminhamento", () => {
  const primeiro = finalizarResultadoAgente(configInicialAgente, [pedido], {}, rascunho);
  const resultado = finalizarResultadoAgente(configInicialAgente, [
    pedido, { role: "assistant", content: primeiro.resposta }, { role: "user", content: "Não quero informar." },
  ], {}, modeloEncaminha);
  expect(resultado).toMatchObject({ estado: "humano", encaminhar: true });
  expect(resultado.resumo).toContain("Faltou coletar: nome, estado e ramo de atuação.");
});
