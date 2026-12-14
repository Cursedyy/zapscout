// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { diasDaCompetencia } from "@/lib/mimo-indicadores";

const api = vi.hoisted(() => ({ consultar: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-indicadores.functions", () => ({ indicadoresTelevendasMimo: api.consultar }));
import { MimoIndicadoresTelevendas } from "./mimo-indicadores-televendas";
afterEach(cleanup);

it("consolida o ano com um mês por linha", async () => {
  api.consultar.mockImplementation(async ({ data: { competencia } }: { data: { competencia: string } }) => ({
    permitido: true, competencia, hoje: "2026-12-14", temVendas: true, metas: { metas: {} },
    dias: diasDaCompetencia(competencia).map((data, i) => ({
      data, util: true, faturamentoOrcado: 100, faturamentoRealizado: i ? 0 : 250000, investimento: 0,
      clientes: i ? 0 : 2, capturados: i ? 0 : 40, qualificados: i ? 0 : 10, convertidos: i ? 0 : 2,
    })),
  }));
  render(<QueryClientProvider client={new QueryClient()}><MimoIndicadoresTelevendas /></QueryClientProvider>);
  const janeiro = within(await screen.findByRole("row", { name: /jan/i }));
  expect(await janeiro.findByText("2.500,00")).toBeTruthy();
  expect(janeiro.getByText("5%")).toBeTruthy();
  expect(api.consultar).toHaveBeenCalledTimes(12);
});
