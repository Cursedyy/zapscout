import { expect, it } from "vitest";
import { avisoFeedbackConcluido } from "./mimo-feedback";

const base = {
  estado: "recebido",
  novoEstado: "concluido",
  titulo: "  Filtro   por canal ",
  criado_por: "autor",
  alteradoPor: "admin",
};

it("avisa o autor quando o feedback passa a concluído", () => {
  expect(avisoFeedbackConcluido(base)).toEqual({
    user_id: "autor",
    tipo: "feedback_concluido",
    titulo: "Seu feedback foi concluído 🎉",
    descricao:
      '"Filtro por canal" já está no painel. Obrigado por ajudar a melhorar a MiMo! Toque para ver.',
    link: "/mimo/feedbacks",
  });
});

it("não avisa de novo, nem em outras situações, nem a própria pessoa que concluiu", () => {
  expect(avisoFeedbackConcluido({ ...base, estado: "concluido" })).toBeNull();
  expect(avisoFeedbackConcluido({ ...base, novoEstado: "em_analise" })).toBeNull();
  expect(avisoFeedbackConcluido({ ...base, novoEstado: "arquivado" })).toBeNull();
  expect(avisoFeedbackConcluido({ ...base, alteradoPor: "autor" })).toBeNull();
});

it("encurta títulos longos", () => {
  const aviso = avisoFeedbackConcluido({ ...base, titulo: "x".repeat(100) });
  expect(aviso?.descricao.startsWith(`"${"x".repeat(79)}…"`)).toBe(true);
});
