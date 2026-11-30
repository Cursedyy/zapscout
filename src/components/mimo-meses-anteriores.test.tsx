// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { resumirMeses, type LeadDash } from "@/lib/mimo-dashboard";
import { montarDemonstrativoMes } from "@/lib/mimo-vendas-mensais";

const f = vi.hoisted(() => ({ historico: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-dashboard.functions", () => ({ historicoMensalMimo: f.historico }));
import { MimoMesesAnteriores } from "./mimo-meses-anteriores";

afterEach(() => { cleanup(); f.historico.mockReset(); });
const lead = (entrada: string, fechado?: string, valor = 1000): LeadDash => ({
  entrada_em: `${entrada}T15:00:00Z`, perfil: "loja", origem: "whatsapp", campanha_origem: "",
  qualificacao: fechado ? "qualificado" : "pendente", etapa: fechado ? "pedido_fechado" : "novo",
  conversao_em: fechado ? `${fechado}T15:00:00Z` : null, valor_pedido: fechado ? valor : null,
});

it("resume cada mês com a coorte do próprio mês e só usa vendas registradas", () => {
  const leads = [lead("2026-10-05", "2026-10-20"), lead("2026-10-30", "2026-11-03"), lead("2026-11-10"), lead("2026-11-12", "2026-11-13", 2500)];
  const vendasNov = { competencia: "2026-11-01", demonstrativo: montarDemonstrativoMes("2026-11-01", 5_000_000), ajustes: { "2026-11-03": 2_500_000 } };
  const [nov, out] = resumirMeses(["2026-11-01", "2026-10-01"], leads, [], [vendasNov, { competencia: "lixo" }]);
  expect(nov).toMatchObject({ competencia: "2026-11-01", leads: 2, clientes: 1, receita: 2500, vendas: { orcado: 5_000_000, realizado: 2_500_000, coberturaBps: 5000 } });
  // O lead de 30/10 fechou só em novembro: conta como lead de outubro, mas não como cliente de outubro.
  expect(out).toMatchObject({ competencia: "2026-10-01", leads: 2, clientes: 1, receita: 1000, taxaConversao: 50, vendas: null });
});

it("mostra as miniaturas e abre o mês escolhido no dashboard", async () => {
  f.historico.mockResolvedValue({ permitido: true, escopo: "empresa", meses: [
    { competencia: "2026-11-01", leads: 817, qualificados: 26, clientes: 31, receita: 54000, taxaConversao: 3.79, investimento: 3661.82, cacMidia: 118.12,
      vendas: { orcado: 5_000_000, realizado: 5_245_497, coberturaBps: 10491, diferenca: 245_497 } },
    { competencia: "2026-10-01", leads: 10, qualificados: 1, clientes: 0, receita: 0, taxaConversao: 0, investimento: null, cacMidia: null, vendas: null },
  ] });
  const escolher = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { rerender } = render(<QueryClientProvider client={qc}><MimoMesesAnteriores selecionado={{ inicio: "2026-12-01", fim: "2026-12-01" }} escolher={escolher} /></QueryClientProvider>);
  const nov = await screen.findByRole("button", { name: /nov.*2026/i });
  expect(nov.textContent).toMatch(/52\.455/);
  expect(nov.textContent).toMatch(/104,9% da meta/);
  expect(nov.textContent).toMatch(/817 leads · 31 clientes/);
  expect(screen.getByRole("button", { name: /out.*2026/i }).textContent).toMatch(/em pedidos fechados/);
  expect(screen.queryByText("Voltar ao mês atual")).toBeNull();
  fireEvent.click(nov);
  expect(escolher).toHaveBeenCalledWith({ inicio: "2026-11-01", fim: "2026-11-30" });
  rerender(<QueryClientProvider client={qc}><MimoMesesAnteriores selecionado={{ inicio: "2026-11-01", fim: "2026-11-30" }} escolher={escolher} /></QueryClientProvider>);
  expect(nov.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByText("Voltar ao mês atual"));
  expect(escolher).toHaveBeenLastCalledWith(null);
});

const vazio = (competencia: string) => ({ competencia, leads: 0, qualificados: 0, clientes: 0, receita: 0, taxaConversao: null, investimento: null, cacMidia: null, vendas: null });

it("esconde os meses sem nenhum dado e some quando todos estão vazios", async () => {
  f.historico.mockResolvedValueOnce({ permitido: true, escopo: "empresa", meses: [
    { ...vazio("2026-11-01"), leads: 1 }, vazio("2026-10-01"), vazio("2026-09-01"),
  ] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MimoMesesAnteriores selecionado={{ inicio: "2026-12-01", fim: "2026-12-01" }} escolher={vi.fn()} /></QueryClientProvider>);
  expect((await screen.findByRole("button", { name: /nov.*2026/i })).textContent).toMatch(/1 lead · 0 clientes/);
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  cleanup();
  f.historico.mockResolvedValueOnce({ permitido: true, escopo: "empresa", meses: [vazio("2026-10-01"), vazio("2026-09-01")] });
  const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(<QueryClientProvider client={qc2}><MimoMesesAnteriores selecionado={{ inicio: "2026-12-01", fim: "2026-12-01" }} escolher={vi.fn()} /></QueryClientProvider>);
  await waitFor(() => expect(f.historico).toHaveBeenCalledTimes(2));
  await new Promise((r) => setTimeout(r, 50));
  expect(container.textContent).toBe("");
});
