import { describe, it, expect } from "vitest";
import { unidadeSchema, atividadeSchema, marcarRespondidas } from "./mimo-carteira";
describe("carteira MiMo", () => {
  it("mant?m unidades não classificadas e não abordadas por padrão", () => {
    const u = unidadeSchema.parse({ nome: "Unidade Centro" });
    expect(u.classe).toBe("");
    expect(u.situacao).toBe("Não abordado");
    expect(u.responsavel_id).toBeNull();
  });
  it("não aceita situa??o comercial ou classe fora do cat?logo", () => {
    expect(unidadeSchema.safeParse({ nome: "Unidade", classe: "D" }).success).toBe(false);
    expect(unidadeSchema.safeParse({ nome: "Unidade", situacao: "Pago" }).success).toBe(false);
  });
  it("exige unidade identificada e prazo v?lido para atividade", () => {
    expect(
      atividadeSchema.safeParse({
        unidade_id: "qualquer",
        tipo: "WhatsApp",
        prazo: "amanhã",
        descricao: "Retornar",
      }).success,
    ).toBe(false);
  });
});

it("marca a melhor resposta de cada unidade", () => {
  const r = marcarRespondidas(
    [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }],
    [
      { id: "1", unidade_id: "a" },
      { id: "2", unidade_id: "a" },
      { id: "3", unidade_id: "c" },
      { id: "4", unidade_id: "d", autorizou_em: "2026-12-18T12:00:00Z" },
    ],
    [
      { conversa_id: "1", texto: "Pode me mandar o catálogo?" },
      { conversa_id: "2", texto: "Agradecemos seu contato. Em breve retornaremos." },
      { conversa_id: "3", texto: "Agradecemos seu contato. Em breve retornaremos." },
    ],
  );
  expect(r.map((u) => u.respondeu)).toEqual(["pessoa", null, "automatica", "autorizou"]);
});
