import { describe, expect, it } from "vitest";
import {
  arquivoComprovanteSchema,
  nomeArquivoComprovante,
  nomeExibidoComprovante,
} from "./mimo-comprovante-pix";

const id = "3f2b1c9a-1111-4222-8333-944455556666";

describe("comprovante de Pix", () => {
  it("gera nome seguro que passa na própria validação", () => {
    const arquivo = nomeArquivoComprovante(id, "Comprovação Pix (1).JPEG", "image/jpeg");
    expect(arquivoComprovanteSchema.parse(arquivo)).toBe(arquivo);
    expect(nomeExibidoComprovante(arquivo)).toBe("Comprovacao-Pix-1-.jpg");
  });
  it("recusa caminhos forjados", () => {
    expect(arquivoComprovanteSchema.safeParse(`../${id}__a.pdf`).success).toBe(false);
    expect(arquivoComprovanteSchema.safeParse(`${id}__../a.pdf`).success).toBe(false);
  });
  it("o módulo de funções carrega", async () => {
    await expect(import("./mimo-comprovante-pix.functions")).resolves.toBeTruthy();
  });
});
