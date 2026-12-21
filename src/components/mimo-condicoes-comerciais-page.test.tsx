// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MimoCondicoesComerciaisPage } from "@/components/mimo-condicoes-comerciais-page";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));

afterEach(cleanup);

const secao = (nome: string) => within(screen.getByRole("region", { name: nome }));

it("mostra as condições de pagamento vigentes", () => {
  render(<MimoCondicoesComerciaisPage />);
  expect(screen.getByRole("heading", { level: 1, name: "Condições comerciais" })).toBeTruthy();
  const formas = secao("Formas de pagamento");
  expect(formas.getByText(/5% de desconto, automático e permanente/)).toBeTruthy();
  expect(
    formas.getByText(/De 1x a 3x sem juros.*De 4x a 12x a taxa da maquininha é repassada/),
  ).toBeTruthy();
  expect(
    formas.getByText(
      /Padrão: até 4 parcelas, com vencimentos em 21, 28, 35 e 42 dias, e mínimo de R\$ 500,00 por parcela/,
    ),
  ).toBeTruthy();
  const parcelamento = secao("Prazo e parcelamento");
  expect(
    parcelamento.getByText("Até 4 parcelas, com vencimentos em 21, 28, 35 e 42 dias."),
  ).toBeTruthy();
  expect(parcelamento.getByText("R$ 500,00 por parcela.")).toBeTruthy();
  expect(
    parcelamento.getByText(/ticket de compra mais elevado, mediante aprovação da Diretoria/),
  ).toBeTruthy();
  expect(parcelamento.getByText("Tratadas como exceção, com validação interna.")).toBeTruthy();
  expect(parcelamento.getByText("Respeitar o prazo médio máximo de 60 dias.")).toBeTruthy();
  const primeira = secao("Primeira compra");
  expect(primeira.getByText("R$ 800,00 na primeira compra.")).toBeTruthy();
  expect(primeira.getByText("R$ 800,00 a R$ 1.499,99")).toBeTruthy();
  expect(primeira.getByText("R$ 1.500,00 a R$ 5.000,00")).toBeTruthy();
  expect(primeira.getByText("Pagamento integral via Pix ou cartão.")).toBeTruthy();
  expect(
    primeira.getByText(
      /entrada de 30% e os boletos fixos de 21 e 28 dias deixaram de ser obrigatórios/,
    ),
  ).toBeTruthy();
  for (const nome of [
    "Cadastro para boleto",
    "Análise de crédito",
    "Frete",
    "Brinde",
    "Endereço de entrega",
    "Responsabilidades e aprovação",
  ])
    expect(screen.getByRole("region", { name: nome })).toBeTruthy();
  expect(screen.getByRole("list", { name: "Fluxo de aprovação" }).textContent).toContain(
    "5. Expedição",
  );
});

it("leva à Análise de crédito só para quem pode abri-la", () => {
  render(<MimoCondicoesComerciaisPage />);
  expect(screen.queryByRole("link", { name: "Abrir a Análise de crédito" })).toBeNull();
  cleanup();
  render(<MimoCondicoesComerciaisPage veAnaliseCredito />);
  expect(
    screen.getByRole("link", { name: "Abrir a Análise de crédito" }).getAttribute("href"),
  ).toBe("/mimo/analise-credito");
});
