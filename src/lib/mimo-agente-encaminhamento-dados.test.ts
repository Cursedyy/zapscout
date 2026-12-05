import { expect, it } from "vitest";
import { configInicialAgente, finalizarResultadoAgente, type MensagemAgente } from "./mimo-agente";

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
