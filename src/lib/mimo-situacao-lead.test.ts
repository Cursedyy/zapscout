import { expect, it } from "vitest";
import { situacaoLead, type SinaisLead } from "./mimo-situacao-lead";

const agora = Date.parse("2026-11-29T12:00:00Z");
const recente = "2026-11-28T12:00:00Z";
const antigo = "2026-11-20T12:00:00Z";
const base: SinaisLead = {
  etapa: "novo",
  qualificacao: "pendente",
  ultimoContatoEm: recente,
  foiRespondido: false,
  temPedidoConfirmado: false,
};

it.each<[string, Partial<SinaisLead>, string]>([
  ["pedido confirmado vence perdido", { etapa: "perdido", temPedidoConfirmado: true }, "cliente"],
  ["fechamento registrado no cadastro", { etapa: "pedido_fechado" }, "cliente"],
  ["perdido", { etapa: "perdido", foiRespondido: true }, "perdido"],
  ["sem resposta nossa continua novo", { ultimoContatoEm: antigo }, "novo"],
  ["respondido", { foiRespondido: true }, "contato_realizado"],
  ["qualificado", { qualificacao: "qualificado" }, "em_negociacao"],
  ["respondido e silencioso", { foiRespondido: true, ultimoContatoEm: antigo }, "parado"],
  ["negociação silenciosa", { etapa: "em_negociacao", ultimoContatoEm: antigo }, "parado"],
])("%s", (_nome, sinais, esperado) => {
  expect(situacaoLead({ ...base, ...sinais }, agora)).toBe(esperado);
});
