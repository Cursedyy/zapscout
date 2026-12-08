import { describe, expect, it } from "vitest";
import { periodoOmieSchema, periodoOmieSemVendedorSchema } from "./mimo-relatorios-omie";

describe("server functions dos Relatórios Omie", () => {
  it("o módulo carrega (o Zod 4 recusa .omit() em esquema com refine)", async () => {
    const modulo = await import("./mimo-relatorios-omie.functions");
    expect(modulo.relatorioSeparacaoOmie).toBeDefined();
    expect(modulo.relatorioNotasLiquidasOmie).toBeDefined();
    expect(modulo.relatorioSkuClientesOmie).toBeDefined();
    expect(modulo.relatorioEstoqueOmie).toBeDefined();
    expect(modulo.relatorioDemandaMesOmie).toBeDefined();
    expect(modulo.referenciaDemandaOmie).toBeDefined();
    expect(modulo.categoriasDemandaOmie).toBeDefined();
  });
  it("período sem vendedor recusa vendedor e mantém as regras de datas", () => {
    const p = { inicio: "2026-11-01", fim: "2026-11-30" };
    expect(periodoOmieSemVendedorSchema.parse(p)).toEqual(p);
    expect(periodoOmieSemVendedorSchema.safeParse({ ...p, vendedor: 7 }).success).toBe(false);
    expect(periodoOmieSemVendedorSchema.safeParse({ inicio: "2026-11-30", fim: "2026-11-01" }).success).toBe(false);
    expect(periodoOmieSemVendedorSchema.safeParse({ inicio: "2026-01-01", fim: "2026-11-30" }).success).toBe(false);
    expect(periodoOmieSchema.parse({ ...p, vendedor: 7 })).toEqual({ ...p, vendedor: 7 });
  });
});
