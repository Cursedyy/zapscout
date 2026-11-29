// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MimoRelatoriosOmiePage } from "./mimo-relatorios-omie-page";

const api = vi.hoisted(() => ({ separar: vi.fn(), notas: vi.fn(), sku: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-relatorios-omie.functions", () => ({
  relatorioSeparacaoOmie: api.separar,
  relatorioNotasLiquidasOmie: api.notas,
  relatorioSkuClientesOmie: api.sku,
}));

const mensagem =
  "Para consultar o Omie, é preciso ativar o add-on de API na Omie Store. Solicite a ativação à administração.";

beforeEach(() => {
  const recusa = { disponivel: false, mensagem };
  api.separar.mockResolvedValue(recusa);
  api.notas.mockResolvedValue(recusa);
  api.sku.mockResolvedValue(recusa);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("mostra a recusa amigável nas três abas sem renderizar HTML de erro", async () => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MimoRelatoriosOmiePage />
    </QueryClientProvider>,
  );

  expect(await screen.findByText(mensagem)).toBeTruthy();
  await userEvent.click(screen.getByRole("tab", { name: "Líquido por NF" }));
  expect(await screen.findByText(mensagem)).toBeTruthy();
  await userEvent.click(screen.getByRole("tab", { name: "SKU por cliente" }));
  expect(await screen.findByText(mensagem)).toBeTruthy();
  expect(document.body.textContent).not.toContain("This page didn't load");
  expect(document.body.textContent).not.toContain("<html");
});
