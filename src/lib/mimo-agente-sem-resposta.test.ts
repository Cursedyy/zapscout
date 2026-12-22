import { describe, expect, it } from "vitest";
import {
  avisosSemResposta,
  leadEncerrado,
  MARCAS_SEM_RESPOSTA,
  prazoUmaHoraUtil,
  respondidosPorHumano,
  textoSemResposta,
} from "./mimo-agente-sem-resposta";

// Horário de São Paulo = UTC−3.
const sp = (dataHora: string) => new Date(`${dataHora}:00-03:00`);
const aviso = (lead_id: string, enviado: string, extra: Partial<{ alerta: string; atendido_em: string | null; erro: string | null }> = {}) => ({
  alerta: `al-${lead_id}-${enviado}`,
  lead_id,
  criado_em: sp(enviado).toISOString(),
  enviado_em: sp(enviado).toISOString(),
  atendido_em: null,
  erro: null,
  ...extra,
});

describe("1 hora útil", () => {
  it("dentro do horário vence uma hora depois", () => {
    expect(prazoUmaHoraUtil(sp("2026-12-21T14:00"))).toEqual(sp("2026-12-21T15:00"));
  });
  it("antes das 9h conta a partir da abertura", () => {
    expect(prazoUmaHoraUtil(sp("2026-12-21T07:10"))).toEqual(sp("2026-12-21T10:00"));
  });
  it("depois das 18h vale a abertura do dia útil seguinte", () => {
    expect(prazoUmaHoraUtil(sp("2026-12-22T20:00"))).toEqual(sp("2026-12-23T10:00"));
  });
  it("a sobra do fim da tarde de sexta vai para segunda", () => {
    expect(prazoUmaHoraUtil(sp("2026-12-18T17:30"))).toEqual(sp("2026-12-21T09:30"));
    expect(prazoUmaHoraUtil(sp("2026-12-19T11:00"))).toEqual(sp("2026-12-21T10:00"));
  });
  it("pula feriado nacional (Natal numa sexta)", () => {
    expect(prazoUmaHoraUtil(sp("2026-12-24T17:30"))).toEqual(sp("2026-12-28T09:30"));
  });
});

describe("quem recebe o segundo aviso", () => {
  const segunda14h = aviso("a", "2026-12-21T14:00");
  it("só depois de vencer 1 hora útil e por até 3 horas", () => {
    expect(avisosSemResposta([segunda14h], sp("2026-12-21T14:59"))).toEqual([]);
    expect(avisosSemResposta([segunda14h], sp("2026-12-21T15:00"))).toEqual([segunda14h]);
    expect(avisosSemResposta([segunda14h], sp("2026-12-21T18:01"))).toEqual([]);
  });
  it("lead escalado na sexta à noite é cobrado na segunda", () => {
    const sexta = aviso("b", "2026-12-18T19:00");
    expect(avisosSemResposta([sexta], sp("2026-12-19T12:00"))).toEqual([]);
    expect(avisosSemResposta([sexta], sp("2026-12-21T10:05"))).toEqual([sexta]);
  });
  it("uma vez por lead: um aviso anterior já marcado segura o novo", () => {
    const antigo = aviso("a", "2026-12-18T10:00", { erro: MARCAS_SEM_RESPOSTA.enviado });
    expect(avisosSemResposta([antigo, segunda14h], sp("2026-12-21T15:10"))).toEqual([]);
    expect(avisosSemResposta([segunda14h], sp("2026-12-21T15:10"), { avisados: new Set(["a"]) })).toEqual([]);
  });
  it("vale o aviso mais recente do lead", () => {
    const manha = aviso("a", "2026-12-21T10:00");
    expect(avisosSemResposta([manha, segunda14h], sp("2026-12-21T11:30"))).toEqual([]);
    expect(avisosSemResposta([segunda14h, manha], sp("2026-12-21T15:30"))).toEqual([segunda14h]);
  });
  it("atendimento marcado no grupo, resposta na conversa ou lead encerrado não recebem", () => {
    const agora = sp("2026-12-21T15:30");
    expect(avisosSemResposta([{ ...segunda14h, atendido_em: sp("2026-12-21T14:10").toISOString() }], agora)).toEqual([]);
    expect(avisosSemResposta([segunda14h], agora, { respondidos: new Set(["a"]) })).toEqual([]);
    expect(avisosSemResposta([segunda14h], agora, { encerrados: new Set(["a"]) })).toEqual([]);
  });
});

describe("resposta humana", () => {
  const avisoEm = new Map([["a", sp("2026-12-21T14:00").toISOString()], ["b", sp("2026-12-21T14:00").toISOString()]]);
  it("mensagem do agente não conta; da equipe depois do aviso conta", () => {
    const enviadas = [
      { lead_id: "a", contato_em: sp("2026-12-21T14:05").toISOString(), message_id: "robo-1" },
      { lead_id: "b", contato_em: sp("2026-12-21T13:00").toISOString(), message_id: "humano-antes" },
      { lead_id: "b", contato_em: sp("2026-12-21T14:30").toISOString(), message_id: "humano-1" },
    ];
    expect(respondidosPorHumano(enviadas, new Set(["robo-1"]), avisoEm)).toEqual(new Set(["b"]));
    expect(respondidosPorHumano(enviadas.slice(0, 2), new Set(["robo-1"]), avisoEm)).toEqual(new Set());
  });
  it("lead perdido, com pedido fechado ou não qualificado está encerrado", () => {
    expect(leadEncerrado({ etapa: "novo", qualificacao: "pendente" })).toBe(false);
    expect(leadEncerrado({ etapa: "perdido", qualificacao: "pendente" })).toBe(true);
    expect(leadEncerrado({ etapa: "pedido_fechado", qualificacao: "qualificado" })).toBe(true);
    expect(leadEncerrado({ etapa: "contato_realizado", qualificacao: "nao_qualificado" })).toBe(true);
    // Recompra: fechado antes do aviso continua recebendo; fechado depois, não.
    const fechado = { etapa: "pedido_fechado", qualificacao: "qualificado", conversao_em: "2026-12-10T12:00:00Z" };
    expect(leadEncerrado(fechado, "2027-01-08T13:00:00Z")).toBe(false);
    expect(leadEncerrado(fechado, "2026-12-09T13:00:00Z")).toBe(true);
  });
});

describe("texto", () => {
  it("destaca a falta de resposta e traz quem é, o horário e os links", () => {
    const t = textoSemResposta({
      id: "6f1c2a8e-1d2b-4c3d-9e4f-5a6b7c8d9e0f", nome_contato: "Hércules *Silva*", nome_empresa: "Hércules",
      estado: "MG", ramo: "Mercadinho", telefone_normalizado: "5534991234567",
    }, sp("2026-12-21T14:00").toISOString());
    expect(t.startsWith("*⚠️ SEM RESPOSTA HÁ 1 H · MiMo*")).toBe(true);
    expect(t).toContain("Hércules Silva · MG\nMercadinho");
    expect(t).toContain("em 21/12 às 14:00");
    expect(t).toContain("https://wa.me/5534991234567");
    expect(t).toContain("https://zapscout.com.br/mimo/leads?lead=6f1c2a8e-1d2b-4c3d-9e4f-5a6b7c8d9e0f");
  });
});
