// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { calcularVendasMensais, montarDemonstrativoMes } from "@/lib/mimo-vendas-mensais";

const f = vi.hoisted(() => ({ consultar: vi.fn(), funil: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/mimo-vendas-mensais.functions", () => ({ consultarVendasMensais: f.consultar, salvarValorVendas: vi.fn() }));
vi.mock("@/lib/mimo-sales-performance.functions", () => ({ funilPeriodosMimo: vi.fn() }));
vi.mock("@/lib/mimo-indicadores.functions", () => ({ indicadoresTelevendasMimo: f.funil }));
import { MimoVendasMensais } from "./mimo-vendas-mensais";
afterEach(cleanup);

const mes = (competencia: string) => ({
  ...calcularVendasMensais({ competencia, demonstrativo: montarDemonstrativoMes(competencia, 5_000_000), ajustes: {} }),
  competencias: ["2026-12-01", "2026-11-01"],
});

it("abre no mês mais recente e consulta um mês anterior escolhido", async () => {
  f.consultar.mockImplementation(async ({ data }) => mes(data.competencia ?? "2026-12-01"));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MimoVendasMensais /></QueryClientProvider>);
  const seletor = await screen.findByLabelText("Mês das vendas diárias");
  expect(f.consultar).toHaveBeenCalledWith({ data: {} });
  expect((seletor as HTMLSelectElement).value).toBe("2026-12-01");
  fireEvent.change(seletor, { target: { value: "2026-11-01" } });
  await waitFor(() => expect(f.consultar).toHaveBeenLastCalledWith({ data: { competencia: "2026-11-01" } }));
  expect(await screen.findByText(/Vendas em novembro de 2026/)).toBeTruthy();
});

it("só lê investimento e leads por dia quando o detalhe é aberto", async () => {
  f.consultar.mockImplementation(async () => mes("2026-12-01"));
  f.funil.mockResolvedValue({ permitido: true, dias: [
    { data: "2026-12-05", investimento: 1234, capturados: 7, qualificados: 2, convertidos: 1 },
  ] });
  const { container } = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MimoVendasMensais /></QueryClientProvider>);
  await screen.findByText("Detalhe por dia");
  expect(f.funil).not.toHaveBeenCalled();
  const detalhe = container.querySelector("details")!;
  detalhe.open = true;
  fireEvent(detalhe, new Event("toggle"));
  expect(await screen.findByRole("columnheader", { name: "Leads" })).toBeTruthy();
  expect(f.funil).toHaveBeenCalledWith({ data: { competencia: "2026-12-01" } });
  // Sábado 05/12 entra na segunda 07/12.
  expect(screen.getByRole("row", { name: /07\/12/ }).textContent).toContain("12,34721");
});
