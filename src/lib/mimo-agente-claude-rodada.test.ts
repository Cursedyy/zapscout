import { describe, expect, it } from "vitest";
import {
  assuntoAtendimentoAgente,
  consignadoAgente,
  exigirDadosEncaminhamentoAgente,
  motivoObrigatorioAgente,
  respostaEncaminhamento,
  RESPOSTA_CONSIGNADO_AGENTE,
} from "./mimo-agente";

// Simulator round with Claude Haiku 5.5 and the owner's decisions (09/12/2026).
describe("consignado: a MiMo não trabalha", () => {
  it.each(["é consignado?", "é pra vender consignado ???", "vocês trabalham em consignação?"])(
    "reconhece: %s",
    (texto) => {
      expect(consignadoAgente(texto)).toBe(true);
      expect(motivoObrigatorioAgente(texto)).toBeNull();
    },
  );
  it("resposta aprovada diz não", () =>
    expect(RESPOSTA_CONSIGNADO_AGENTE).toMatch(/não trabalha com consignado/));
});

describe("suporte vai direto para a equipe", () => {
  it.each([
    "o produto veio amassado",
    "a caixa chegou danificada",
    "a mercadoria veio estragada",
    "o pedido veio faltando item",
    "a embalagem chegou violada",
    "os produtos vieram vencidos",
  ])("reclamação de produto é suporte: %s", (texto) =>
    expect(assuntoAtendimentoAgente(texto)).toBe("suporte"),
  );

  it.each(["quero revender na minha loja", "sou de SC, quanto é o mínimo"])(
    "sem falso suporte: %s",
    (texto) => expect(assuntoAtendimentoAgente(texto)).not.toBe("suporte"),
  );

  it("encaminha sem pedir estado e ramo", () => {
    const resultado = {
      resposta:
        "Sinto muito pelo ocorrido. Vou encaminhar sua conversa à equipe de suporte da MiMo.",
      dados: {},
      estado: "humano" as const,
      encaminhar: true,
      motivo: "suporte",
      resumo: "",
    };
    const r = exigirDadosEncaminhamentoAgente(
      resultado as never,
      [{ role: "user", content: "o produto veio amassado" }] as never,
    );
    expect(r).toMatchObject({ estado: "humano", encaminhar: true });
    expect(r.resposta).not.toMatch(/estado|ramo/);
  });

  it("mensagem de suporte acolhe a reclamação", () => {
    const c = { horarios: [], disponibilidade: "" } as never;
    expect(respostaEncaminhamento(c, "suporte")).toContain("equipe de suporte");
  });
});
