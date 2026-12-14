import { expect, it } from "vitest";
import { modelosMensagemMimo, RESPOSTA_RAPIDA_MIMO, respostaRapidaMimo } from "./mimo-resposta-rapida";
it("personaliza com nome/empresa do contexto explícito sem inferir o negócio", () => {
  const a = respostaRapidaMimo({ nomeContato: "Érica Lima", nomeEmpresa: "Empório A" });
  const b = respostaRapidaMimo({ nomeContato: "Bruno Silva", nomeEmpresa: "Mercado B" });
  expect(a.texto).toBe(
    "Olá, Érica! Posso te ajudar com o catálogo, as opções de produtos e as condições para o primeiro pedido de Empório A.",
  );
  expect(b.texto).toContain("Olá, Bruno!");
  expect(b.texto).toContain("Mercado B");
  expect(b.texto).not.toContain("Érica");
  expect(b.texto).not.toContain("Empório A");
});
it("preserva o modelo e avisa quando faltam campos", () => {
  const r = respostaRapidaMimo({});
  expect(r.texto).toBe(`Olá! ${RESPOSTA_RAPIDA_MIMO}`);
  expect(r.aviso).toContain("saudação neutra");
  expect(r.aviso).toContain("Empresa não informada");
});
it("não usa empresa como nome de pessoa e normaliza controles sem inserir conteúdo externo", () => {
  const r = respostaRapidaMimo({ nomeContato: "123", nomeEmpresa: " Mercado\nB " });
  expect(r.texto).toMatch(/^Olá! /);
  expect(r.texto).toContain("Mercado B");
  expect(r.texto).not.toContain("\n");
  expect(respostaRapidaMimo({ nomeEmpresa: "x".repeat(201) }).texto).toBe(
    `Olá! ${RESPOSTA_RAPIDA_MIMO}`,
  );
});
it("modelos saudam pelo primeiro nome e ficam neutros sem nome válido", () => {
  const dia = new Date("2026-12-15T12:00:00Z");
  expect(modelosMensagemMimo("Érica Lima", dia).every((m) => m.texto.startsWith("Oi, Érica!"))).toBe(true);
  expect(modelosMensagemMimo("123", dia).every((m) => m.texto.startsWith("Oi! "))).toBe(true);
});
it("a condição por volume some depois de 29/12 no horário de São Paulo", () => {
  const ids = (data: string) => modelosMensagemMimo("Ana", new Date(data)).map((m) => m.id);
  expect(ids("2026-12-30T02:59:00Z")).toContain("loja");
  expect(ids("2026-12-30T03:00:00Z")).not.toContain("loja");
});
