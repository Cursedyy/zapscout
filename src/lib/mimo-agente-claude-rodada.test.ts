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
