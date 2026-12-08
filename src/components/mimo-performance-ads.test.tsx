// @vitest-environment happy-dom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { MimoPerformanceAds } from "./mimo-performance-ads";

const api = vi.hoisted(() => ({ consultar: vi.fn(), salvar: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-performance-ads.functions", () => ({ performanceMetaAdsMimo: api.consultar }));
vi.mock("@/lib/mimo-metas-indicadores.functions", () => ({ salvarMetasIndicadores: api.salvar }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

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

const mesAtual = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7);
const campanhas = [
  {
    identidade: "id:1", campanha: "Campanha A", alcance: 10000, impressoes: 20000, faturamento: 300000,
    investimento: 100000, capturados: 50, qualificados: 20, convertidos: 5,
  },
  {
    identidade: "id:2", campanha: "Campanha B", alcance: 30000, impressoes: 40000, faturamento: 100000,
    investimento: 300000, capturados: 30, qualificados: 5, convertidos: 1,
  },
];
const resposta = (extra: Record<string, unknown> = {}, metas: Record<string, number> = {}) => ({
  permitido: true,
  competencia: `${mesAtual}-01`,
  periodo: { inicio: "2026-12-01", fim: "2026-12-07", fechado: false },
  metas: { competencia: `${mesAtual}-01`, metas, versao: 3, herdadaDe: null, migracaoPendente: false, podeEditar: true },
  campanhas,
  pedidosDisponiveis: true,
  linhasParciais: 0,
  leadsSemCampanha: 0,
  aviso: null,
  ...extra,
});
const celulas = (linha: HTMLElement) => within(linha).getAllByRole("cell").map((c) => c.textContent);
const linhaDe = (tabela: HTMLElement, nome: string) => within(tabela).getByRole("rowheader", { name: nome }).closest("tr")!;

it("mostra o Painel Geral com Meta, Realizado e Cobertura%", async () => {
  api.consultar.mockResolvedValue(
    resposta({}, {
      ads_faturamento: 800000, ads_investimento: 200000, ads_capturados: 100, ads_qualificados: 50,
    }),
  );
  montar(<MimoPerformanceAds />);
  expect(screen.getByRole("heading", { name: "MiMo | Performance Meta Ads - Televendas" })).toBeTruthy();
  expect(await screen.findByText("Visão acumulada D-1 (dia anterior) · 01/12 a 07/12/2026")).toBeTruthy();
  expect(api.consultar).toHaveBeenCalledWith({ data: { competencia: `${mesAtual}-01` } });

  const geral = screen.getByRole("table", { name: /Painel Geral/ });
  expect(within(geral).getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
    "Painel Geral", "Alcance", "Impressões", "Faturamento", "Investimento", "Leads capturado",
    "Leads qualificado", "Leads convertido", "CPL", "CPQL", "ROAS", "ROI", "Tx capturado", "Tx qualificado",
    "Tx convertido",
  ]);
  expect(celulas(linhaDe(geral, "Meta"))).toEqual([
    "—", "—", "R$ 8.000,00", "R$ 2.000,00", "100", "50", "—", "R$ 20,00", "R$ 40,00", "4,00", "300%", "—", "50%", "—",
  ]);
  expect(celulas(linhaDe(geral, "Realizado"))).toEqual([
    "40.000", "60.000", "R$ 4.000,00", "R$ 4.000,00", "80", "25", "6", "R$ 50,00", "R$ 160,00", "1,00", "0%",
    "0,2%", "31,25%", "7,5%",
  ]);
  const cobertura = linhaDe(geral, "Cobertura%");
  expect(celulas(cobertura)).toEqual([
    "—", "—", "50%", "200%", "80%", "50%", "—", "250%", "400%", "25%", "0%", "—", "62,5%", "—",
  ]);
  // Investimento, CPL e CPQL sem cor; ROAS abaixo da meta em vermelho; volume do mês em andamento sem vermelho.
  const cor = (texto: string) => within(cobertura).getByText(texto).className;
  expect(cor("200%")).not.toMatch(/text-(success|destructive)/);
  expect(cor("250%")).not.toMatch(/text-(success|destructive)/);
  expect(cor("25%")).toMatch(/text-destructive/);
  expect(cor("80%")).not.toMatch(/text-(success|destructive)/);
});

it("lista uma linha por campanha com o período e o TOTAL recalculado", async () => {
  api.consultar.mockResolvedValue(resposta());
  montar(<MimoPerformanceAds />);
  const tabela = await screen.findByRole("table", { name: /por campanha/ });
  expect(within(tabela).getAllByRole("columnheader").slice(0, 3).map((c) => c.textContent)).toEqual([
    "Campanha", "Período", "Alcance",
  ]);
  expect(celulas(linhaDe(tabela, "Campanha A"))).toEqual([
    "01/12 a 07/12/2026", "10.000", "20.000", "R$ 3.000,00", "R$ 1.000,00", "50", "20", "5", "R$ 20,00",
    "R$ 50,00", "3,00", "200%", "0,5%", "40%", "10%",
  ]);
  expect(celulas(linhaDe(tabela, "TOTAL"))).toEqual([
    "01/12 a 07/12/2026", "40.000", "60.000", "R$ 4.000,00", "R$ 4.000,00", "80", "25", "6", "R$ 50,00",
    "R$ 160,00", "1,00", "0%", "0,2%", "31,25%", "7,5%",
  ]);
  expect(within(tabela).getAllByRole("row")).toHaveLength(1 + 2 + 1);
  expect(screen.getByText("Como cada número é calculado")).toBeTruthy();
  expect(screen.getByText(/a mesma pessoa pode ser contada mais de\s+uma vez/)).toBeTruthy();
});

it("salva as metas ads_* do mês com a versão lida", async () => {
  api.consultar.mockResolvedValue(resposta({}, { ads_investimento: 200000 }));
  api.salvar.mockResolvedValue({});
  montar(<MimoPerformanceAds />);
  fireEvent.click(await screen.findByRole("button", { name: "Metas" }));
  const investimento = screen.getByLabelText("Investimento") as HTMLInputElement;
  expect(investimento.value).toBe("2.000,00");
  fireEvent.change(investimento, { target: { value: "2.500,50" } });
  fireEvent.change(screen.getByLabelText("Leads capturados"), { target: { value: "120" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar metas" }));
  await waitFor(() => expect(api.salvar).toHaveBeenCalled());
  expect(api.salvar.mock.calls[0][0].data).toEqual({
    competencia: `${mesAtual}-01`,
    versao: 3,
    metas: {
      ads_alcance: null,
      ads_impressoes: null,
      ads_faturamento: null,
      ads_investimento: 250050,
      ads_capturados: 120,
      ads_qualificados: null,
      ads_convertidos: null,
    },
  });
  await waitFor(() => expect(api.consultar).toHaveBeenCalledTimes(2)); // recarrega depois de salvar
});

it("avisa em vez de mostrar zeros quando a leitura falha, vem vazia ou o mês não tem dia fechado", async () => {
  api.consultar.mockResolvedValue(resposta({ campanhas: null, aviso: "Consulta incompleta. Atualize os indicadores." }));
  montar(<MimoPerformanceAds />);
  expect((await screen.findByRole("alert")).textContent).toMatch(/Consulta incompleta/);
  const geral = screen.getByRole("table", { name: /Painel Geral/ });
  expect(new Set(celulas(linhaDe(geral, "Realizado")))).toEqual(new Set(["—"]));
  expect(screen.queryByRole("table", { name: /por campanha/ })).toBeNull();
  cleanup();

  api.consultar.mockResolvedValue(resposta({ campanhas: [] }));
  montar(<MimoPerformanceAds />);
  expect((await screen.findByRole("alert")).textContent).toMatch(/Nenhuma campanha captada tem dados do Meta Ads/);
  expect(screen.queryByText("TOTAL")).toBeNull();
  cleanup();

  api.consultar.mockResolvedValue(resposta({ campanhas: null, periodo: null }));
  montar(<MimoPerformanceAds />);
  expect(await screen.findByText(/· sem dias fechados neste mês/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Metas" })).toBeTruthy();
  expect(screen.queryByText("TOTAL")).toBeNull();
});

it("sem pedidos (marketing) e com campanha sem dado, explica os campos em branco", async () => {
  api.consultar.mockResolvedValue(
    resposta({
      pedidosDisponiveis: false,
      linhasParciais: 3,
      leadsSemCampanha: 1234,
      campanhas: [
        { ...campanhas[0], faturamento: null, convertidos: null },
        { ...campanhas[1], faturamento: null, convertidos: null, capturados: null, qualificados: null },
      ],
    }),
  );
  montar(<MimoPerformanceAds />);
  expect(await screen.findByText(/dependem dos pedidos/)).toBeTruthy();
  expect(screen.getByText(/1 campanha\(s\) sem algum dado/)).toBeTruthy();
  expect(screen.getByText(/3 linha\(s\) do Meta cobrem datas fora do período/)).toBeTruthy();
  expect(screen.getByText(/1\.234 lead\(s\) do período não têm campanha atribuída/)).toBeTruthy();
  const total = linhaDe(screen.getByRole("table", { name: /por campanha/ }), "TOTAL");
  expect(celulas(total).slice(1, 8)).toEqual(["40.000", "60.000", "—", "R$ 4.000,00", "—", "—", "—"]);
});

it("não aparece sem permissão; mostra erro com nova tentativa; avisa a migração de metas pendente", async () => {
  api.consultar.mockResolvedValue({ permitido: false });
  const { container } = montar(<MimoPerformanceAds />);
  await waitFor(() => expect(container.querySelector("section")).toBeNull());
  cleanup();

  api.consultar.mockRejectedValueOnce(new Error("Não foi possível carregar as metas."));
  api.consultar.mockResolvedValue(
    resposta({ metas: { ...resposta().metas, migracaoPendente: true, podeEditar: false } }),
  );
  montar(<MimoPerformanceAds />);
  expect((await screen.findByRole("alert")).textContent).toMatch(/Não foi possível carregar as metas/);
  fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
  expect(await screen.findByText(/falta aplicar a migração de metas/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Metas" })).toBeNull();
  expect(screen.getByRole("table", { name: /Painel Geral/ })).toBeTruthy();
});
