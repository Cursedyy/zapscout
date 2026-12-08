// @vitest-environment happy-dom
import type { ReactNode } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { MimoCanaisDashboard, MimoDashboardCanalPage } from "./mimo-dashboard-canal-page";

const api = vi.hoisted(() => ({ consultar: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...resto }: { to: string; children: ReactNode }) => (
    <a href={to} {...resto}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/mimo-vendas-canal.functions", () => ({ consultarPedidosSite: api.consultar }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const montar = (ui: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {ui}
    </QueryClientProvider>,
  );

it("a barra de canais leva a cada dashboard e marca o canal atual", () => {
  montar(<MimoCanaisDashboard atual="televendas" />);
  const links = screen.getAllByRole("link");
  expect(links.map((l) => l.textContent)).toEqual([
    "Tele Vendas",
    "Site",
    "Mercado Livre",
    "TikTok",
    "Amazon",
  ]);
  expect(links[0].getAttribute("aria-current")).toBe("page");
  expect(links[1].getAttribute("href")).toBe("/mimo/canal-site");
});

it("Site mostra faturamento, pedidos e ticket médio dos pedidos pagos da loja", async () => {
  const agora = new Date().toISOString();
  api.consultar.mockResolvedValue({
    pedidos: [
      { origem: "shopify", id: "1", numero: "#1", criadoEm: agora, valor: 12_000 },
      { origem: "shopify", id: "2", numero: "#2", criadoEm: agora, valor: 8_000 },
    ],
    shopify: {
      conectada: true,
      erro: null,
      pedidos: 2,
      ignorados: { teste: 0, cancelados: 1, naoPagos: 2, outraMoeda: 0, invalidos: 0 },
    },
    nuvem: { pedidos: 0 },
  });
  montar(<MimoDashboardCanalPage canal="site" />);
  expect(await screen.findByText("Conectado · Shopify")).toBeTruthy();
  expect(screen.getByText("Faturamento do site").nextElementSibling?.textContent).toMatch(/200,00/);
  expect(screen.getByText("Pedidos pagos").nextElementSibling?.textContent).toBe("2");
  expect(screen.getByText("Ticket médio").nextElementSibling?.textContent).toMatch(/100,00/);
  // Mês corrente e o mesmo trecho do mês anterior: duas leituras, nenhuma a mais.
  expect(api.consultar).toHaveBeenCalledTimes(2);
});

it("canal sem integração explica o que falta e não mostra números", () => {
  montar(<MimoDashboardCanalPage canal="amazon" />);
  expect(screen.getByText(/Amazon ainda não\s+está conectado ao painel/)).toBeTruthy();
  expect(screen.queryByText("Faturamento do site")).toBeNull();
  expect(api.consultar).not.toHaveBeenCalled();
});
