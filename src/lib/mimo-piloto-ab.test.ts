import { expect, it } from "vitest";
import { contarPilotoAB, montarPilotoAB, type EventoPilotoAB, type LeadPilotoAB } from "./mimo-piloto-ab";
import { MARCA_QUALIFICACAO_PILOTO_B, PERGUNTA_CATALOGO_PILOTO_B } from "./mimo-agente-opcoes";
import { TRANSICAO_PILOTO_B } from "./mimo-agente-piloto-ab";

const t = (min: number) => new Date(Date.parse("2026-12-16T14:00:00Z") + min * 60_000).toISOString();
const leads: LeadPilotoAB[] = [
  { lead_id: "b1", grupo: "B", entrada_em: t(0), etapa: "em_negociacao" },
  { lead_id: "b2", grupo: "B", entrada_em: t(0), etapa: "novo" },
  { lead_id: "a1", grupo: "A", entrada_em: t(0), etapa: "novo" },
  { lead_id: "a2", grupo: "A", entrada_em: "2026-12-17T14:00:00Z", etapa: "novo" },
];
const ev = (lead_id: string, direcao: "recebida" | "enviada", min: number, texto: string, agente = direcao === "enviada"): EventoPilotoAB =>
  ({ lead_id, direcao, contato_em: t(min), texto, agente });
const eventos = [
  ev("b1", "recebida", 0, "Oi"), ev("b1", "enviada", 1, `Prazer! ${PERGUNTA_CATALOGO_PILOTO_B}`),
  ev("b1", "enviada", 2, `Perfeito! ${MARCA_QUALIFICACAO_PILOTO_B}são três`),
  ev("b1", "recebida", 2, "Sim, pode enviar"), ev("b1", "enviada", 2, `Segue. ${TRANSICAO_PILOTO_B}`),
  ev("b1", "enviada", 5, "Bom dia, sou o Matheus", false), ev("b1", "recebida", 9, "Quero proposta"),
  ev("b2", "recebida", 0, "Oi"), ev("b2", "enviada", 1, `Prazer! ${PERGUNTA_CATALOGO_PILOTO_B}`),
  ev("b2", "enviada", 2, `Perfeito! ${MARCA_QUALIFICACAO_PILOTO_B}são três`),
  ev("b2", "recebida", 2, "Sim"), ev("b2", "enviada", 2, `Segue. ${TRANSICAO_PILOTO_B}`),
  ev("b2", "enviada", 20, "Oi, aqui é o Matheus", false),
  ev("a1", "recebida", 0, "Me manda o catalago?"),
];
const pedidos = [
  { lead_id: "b1", status: "confirmado", created_at: t(30), valor: 150_000, amostra: false },
  { lead_id: "b1", status: "rascunho", created_at: t(31), valor: 99_000, amostra: true },
  { lead_id: "a1", status: "cancelado", created_at: t(30), valor: 50_000, amostra: false },
];

it("conta cada cliente uma vez por etapa e separa A e B", () => {
  const r = montarPilotoAB(leads, eventos, new Set(["b1", "b2"]), pedidos);
  expect(r.total.B).toMatchObject({
    leads: 2, pediramCatalogo: 2, catalogos: 2, abordados: 2, responderam: 1, pediramProposta: 1,
    propostas: 1, compradores: 1, conversao: 50, faturamento: 150_000, ticket: 150_000,
    taxaCatalogo: 100, taxaProposta: 50, taxaFechamento: 100, dentroDe5min: 50, passagensNoHorario: 2,
  });
  expect(r.total.A).toMatchObject({ leads: 2, pediramCatalogo: 1, catalogos: 0, abordados: 0, propostas: 0, compradores: 0, ticket: null, taxaProposta: null });
  expect(r.dias.map((d) => [d.dia, d.A.leads, d.B.leads])).toEqual([["2026-12-16", 1, 2], ["2026-12-17", 1, 0]]);
});
it("sem leads, as taxas ficam vazias", () => {
  expect(contarPilotoAB([], [], new Set(), [])).toMatchObject({ leads: 0, conversao: null, ticket: null });
});
it("o B conta só depois da troca: fica fora quem recebeu o catálogo sem as perguntas", () => {
  const b = (lead_id: string, min: number): LeadPilotoAB => ({ lead_id, grupo: "B", entrada_em: t(min), etapa: "novo" });
  const a: LeadPilotoAB = { lead_id: "a", grupo: "A", entrada_em: t(-60), etapa: "novo" };
  const antigo = ev("antigo", "enviada", 1, `Segue. ${TRANSICAO_PILOTO_B}`);
  const semTroca = montarPilotoAB([b("antigo", 0), a], [antigo], new Set(), []);
  expect([semTroca.bDesde, semTroca.total.A.leads, semTroca.total.B.leads]).toEqual([null, 1, 0]);
  const r = montarPilotoAB([b("antigo", 0), b("retomado", 0), b("novo", 30), a],
    [antigo, ev("retomado", "enviada", 20, `Perfeito! ${MARCA_QUALIFICACAO_PILOTO_B}são três`)], new Set(), []);
  expect([r.bDesde, r.total.A.leads, r.total.B.leads]).toEqual([t(20), 1, 2]);
});
