import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      inputValidator: () => builder,
      handler: (fn: unknown) => fn,
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));

describe("entrada da consulta antes da venda", () => {
  it("o módulo carrega e normaliza documento, valor e CEP", async () => {
    const { consultaPreVendaSchema } = await import("./mimo-credito-fontes.functions");
    expect(
      consultaPreVendaSchema.parse({
        documento: "11.222.333/0001-81",
        valor: 350000,
        cepEntrega: "96010-000",
      }),
    ).toEqual({ documento: "11222333000181", valor: 350000, cepEntrega: "96010000", biro: false });
    expect(consultaPreVendaSchema.parse({ documento: "11222333000181" })).toEqual({
      documento: "11222333000181",
      valor: null,
      cepEntrega: null,
      biro: false,
    });
    expect(
      consultaPreVendaSchema.parse({ documento: "11222333000181", cepEntrega: "" }).cepEntrega,
    ).toBeNull();
    expect(() => consultaPreVendaSchema.parse({ documento: "11222333000180" })).toThrow();
    expect(() =>
      consultaPreVendaSchema.parse({ documento: "11222333000181", cepEntrega: "123" }),
    ).toThrow();
    expect(() =>
      consultaPreVendaSchema.parse({ documento: "11222333000181", valor: -1 }),
    ).toThrow();
  });
});
