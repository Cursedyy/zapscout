import { describe, expect, it } from "vitest";
import { assuntoAtendimentoAgente, motivoObrigatorioAgente } from "./mimo-agente";

// Simulator round with Claude Haiku 5.5 (09/12/2026).
describe("rodada Claude 09/12", () => {
  it.each(["é consignado?", "é pra vender consignado ???", "vocês trabalham em consignação?"])(
    "consignado vai para a equipe: %s",
    (texto) => expect(motivoObrigatorioAgente(texto)).toBe("condicao_comercial"),
  );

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
});

describe("suporte reconhece a reclamação", () => {
  it("pedido de dados do suporte cita a equipe de suporte", async () => {
    const { exigirDadosEncaminhamentoAgente, SUPORTE_EQUIPE_AGENTE } =
      await import("./mimo-agente");
    const resultado = {
      resposta: "Vou encaminhar para a equipe.",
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
    expect(r.resposta).toContain(SUPORTE_EQUIPE_AGENTE);
    expect(r.resposta).not.toContain("sua dúvida");
  });
});
