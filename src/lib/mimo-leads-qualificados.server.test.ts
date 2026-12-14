import { expect, it } from "vitest";
import { ordenarSemProposta } from "./mimo-leads-qualificados.server";

const entrega = (lead_id: string | null, inicio_em: string) => ({ inicio_em, conversa: { lead_id } });

it("lista do mais antigo para o mais novo, uma vez por lead, pela primeira entrega", () => {
  expect(
    ordenarSemProposta(
      [
        entrega("novo", "2026-12-10T12:00:00Z"),
        entrega("antigo", "2026-12-09T12:00:00Z"),
        entrega("antigo", "2026-12-12T12:00:00Z"),
        entrega(null, "2026-12-01T12:00:00Z"),
      ],
      [],
    ),
  ).toEqual(["antigo", "novo"]);
});

it("tira quem tem pedido e mantém quem só recebeu amostra", () => {
  expect(
    ordenarSemProposta(
      [entrega("pedido", "2026-12-09T12:00:00Z"), entrega("amostra", "2026-12-10T12:00:00Z")],
      [
        { lead_id: "pedido", amostra: null },
        { lead_id: "amostra", amostra: "true" },
      ],
    ),
  ).toEqual(["amostra"]);
});
