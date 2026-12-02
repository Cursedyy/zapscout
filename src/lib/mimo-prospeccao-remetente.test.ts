import { describe, expect, it, vi } from "vitest";
import { remetentesProspeccao } from "./mimo-prospeccao-remetente.server";

vi.mock("./mimo-recuperacao-remetente.server", () => ({ tokenVinculoComercial: vi.fn() }));

const vinculo = (id: string, numero: string, finalidade: string | null = "entrada") => ({
  id,
  numero_comercial: numero,
  ativo: true,
  finalidade,
});

function banco(linhas: unknown[], agente: string | null) {
  const tabelas: string[] = [];
  const db = {
    from: (tabela: string) => {
      tabelas.push(tabela);
      return { select: () => ({ eq: async () => ({ data: linhas, error: null }) }) };
    },
    rpc: vi.fn(async () => ({ data: agente, error: null })),
  };
  return { db, tabelas };
}

describe("remetentes da prospecção em massa", () => {
  it("descobre o número do agente pela função do banco, sem ler mimo_agente_config", async () => {
    const { db, tabelas } = banco(
      [vinculo("a", "5511900000001"), vinculo("b", "5511900000002")],
      "a",
    );
    const r = await remetentesProspeccao(db as never, "empresa");
    expect(db.rpc).toHaveBeenCalledWith("mimo_recuperacao_vinculo_ia", { _empresa: "empresa" });
    expect(tabelas).toEqual(["mimo_whatsapp_vinculos"]);
    expect(r.find((x) => x.id === "a")).toMatchObject({
      permitido: false,
      motivo: "É o número do agente de atendimento.",
    });
    expect(r.find((x) => x.id === "b")).toMatchObject({ permitido: true, motivo: "" });
  });

  it("libera os números quando a empresa não tem agente configurado", async () => {
    const { db } = banco([vinculo("b", "5511900000002")], null);
    const r = await remetentesProspeccao(db as never, "empresa");
    expect(r).toEqual([expect.objectContaining({ id: "b", permitido: true })]);
  });
});
