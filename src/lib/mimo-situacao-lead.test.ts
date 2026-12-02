import { expect, it } from "vitest";
import { contarSituacoes, situacaoLead, type SinaisLead } from "./mimo-situacao-lead";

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

const lead = (id: string, extra = {}) => ({ id, empresa_id: "a", entrada_em: antigo, etapa: "novo", ...extra });
const evento = (lead_id: string, direcao: string, contato_em: string, empresa_id = "a") => ({ lead_id, direcao, contato_em, empresa_id });

it("conta por situação, separa Meta Ads e ignora outra empresa", () => {
  const r = contarSituacoes(
    "a",
    [
      lead("1", { origem: "meta_ads" }),
      lead("2", { ultimo_contato_whatsapp_em: antigo }),
      lead("3"),
      lead("4"),
      lead("5", { etapa: "contato_realizado" }),
      lead("x", { empresa_id: "b" }),
    ],
    [
      evento("1", "enviada", recente),
      evento("2", "enviada", antigo),
      evento("2", "recebida", recente),
      evento("3", "enviada", recente, "b"),
    ],
    [
      { lead_id: "4", empresa_id: "a", status: "confirmado" },
      { lead_id: "3", empresa_id: "a", status: "cancelado" },
    ],
    agora,
  );
  expect(r.contato_realizado).toEqual({ total: 2, metaAds: 1 });
  expect(r.novo.total).toBe(1);
  expect(r.cliente.total).toBe(1);
  expect(r.parado.total).toBe(1);
});
