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
  historico: null,
  pedidosDisponiveis: true,
  linhasParciais: 0,
  leadsSemCampanha: 0,
  aviso: null,
  ...extra,
});
const celulas = (linha: HTMLElement) => within(linha).getAllByRole("cell").map((c) => c.textContent);
const linhaDe = (tabela: HTMLElement, nome: string) => within(tabela).getByRole("rowheader", { name: nome }).closest("tr")!;

// Os 60 dias anteriores vêm por campanha; os totais saem daqui.
const historico = [
  {
    identidade: "id:1", campanha: "Campanha A", alcance: 60000, impressoes: 90000, faturamento: 4500000,
    investimento: 1200000, capturados: 240, qualificados: 60, convertidos: 24,
  },
  {
    identidade: "id:2", campanha: "Campanha B", alcance: 60000, impressoes: 90000, faturamento: 1500000,
    investimento: 1800000, capturados: 60, qualificados: 30, convertidos: 6,
  },
];
const placar = (rotulo: string) =>
  within(screen.getByLabelText("Placar do período")).getByText(rotulo, { selector: "dt" }).parentElement!
    .parentElement!.textContent;

it("mostra o funil com Histórico, Meta proporcional, Realizado, Atingimento e Status", async () => {
  // Metas do mês; o período tem 7 dos 31 dias de dezembro.
  api.consultar.mockResolvedValue(
    resposta({ historico }, {
      ads_faturamento: 3100000, ads_investimento: 3100000, ads_capturados: 310, ads_qualificados: 155,
    }),
  );
  montar(<MimoPerformanceAds />);
  expect(screen.getByRole("heading", { name: "Funil do tráfego pago" })).toBeTruthy();
  expect(await screen.findByText("01/12 a 07/12/2026 · 7 dias · até ontem (D-1)")).toBeTruthy();
  expect(api.consultar).toHaveBeenCalledWith({ data: { periodo: "ontem" } });

  const funil = screen.getByRole("table", { name: /Funil do tráfego pago/ });
  expect(within(funil).getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
    "Indicador", "Histórico", "Meta", "Realizado", "Atingimento", "Status",
  ]);
  expect(within(funil).getAllByRole("rowheader").map((c) => c.textContent)).toEqual([
    "Alcance", "Impressões", "Leads capturados", "Leads qualificados", "Leads convertidos",
  ]);
  expect(celulas(linhaDe(funil, "Alcance"))).toEqual(["2.000/dia", "—", "40.0005.714,3/dia", "—", "Sem meta"]);
  // 80 capturados contra 310 × 7 ÷ 31 = 70.
  expect(celulas(linhaDe(funil, "Leads capturados"))).toEqual(["5/dia", "70", "8011,4/dia", "114,3%", "OK"]);
  // 25 qualificados contra 35.
  expect(celulas(linhaDe(funil, "Leads qualificados"))).toEqual(["1,5/dia", "35", "253,6/dia", "71,4%", "Crítico"]);

  // Placar: número grande, meta proporcional, média por dia, "antes" e projeção do mês (× 31 ÷ 7).
  // Investimento, CPL e CPQL sem status.
  expect(placar("Investimento")).toBe(
    "InvestimentoR$ 4.000,00meta R$ 7.000,00 · 57,1% da metaR$ 571,43/dia · antes R$ 500,00/dia" +
      "Projeção do mês: R$ 17.714,29 de R$ 31.000,00",
  );
  expect(placar("Leads capturados")).toBe(
    "Leads capturadosOK80meta 70 · 114,3% da meta11,4/dia · antes 5/diaProjeção do mês: 354 de 310",
  );
  expect(placar("Faturamento")).toMatch(/^FaturamentoCríticoR\$ 4\.000,00meta R\$ 7\.000,00 · 57,1% da meta/);
  expect(placar("CPL")).toMatch(/^CPLR\$ 50,00meta R\$ 100,00 · .*antes R\$ 100,00Quanto menor, melhor$/);
  expect(placar("ROAS")).toBe("ROASOK1,00meta 1,00 · 100% da metaantes 2,00Retorno por R$ 1 investido");

  const cartao = (rotulo: string) => screen.getByText(rotulo, { selector: "dt" }).parentElement!.textContent;
  expect(cartao("Tx qualificado")).toBe("Tx qualificado31,25%Críticometa: 50% · antes: 30%");
  expect(cartao("Tx convertido")).toBe("Tx convertido7,5%meta: — · antes: 10%");
});

it("mostra um funil por campanha e tira do placar as campanhas desmarcadas", async () => {
  api.consultar.mockResolvedValue(resposta({ historico }));
  montar(<MimoPerformanceAds />);
  const caixa = (nome: string) => screen.getByRole("checkbox", { name: nome });
  expect((await screen.findByRole("checkbox", { name: "Campanha A" })).closest("li")!.textContent).toBe(
    "Campanha ACapturados50Qualificados20Convertidos540% qualificam · 25% dos qualificados compram" +
      "InvestimentoR$ 1.000,00CPLR$ 20,00ROAS3,00",
  );
  const total = () => screen.getByText(/^(Todas as campanhas|Campanhas marcadas)/).closest("li")!.textContent;
  expect(total()).toContain("Todas as campanhasCapturados80Qualificados25Convertidos6");
  expect(placar("Leads capturados")).toContain("80");
  expect(placar("Leads capturados")).toContain("antes 5/dia");

  fireEvent.click(caixa("Campanha B"));
  expect(caixa("Campanha B").getAttribute("aria-checked")).toBe("false");
  expect(screen.getByText(/Mostrando 1 de 2 campanhas/)).toBeTruthy();
  expect(total()).toContain("Campanhas marcadas (1)Capturados50Qualificados20Convertidos5");
  // O "antes" passa a ser só o da campanha marcada: 240 ÷ 60 dias.
  expect(placar("Leads capturados")).toMatch(/^Leads capturados50.*antes 4\/dia/);
  const tabela = screen.getByRole("table", { name: /por campanha/ });
  expect(within(tabela).getAllByRole("rowheader").map((c) => c.textContent)).toEqual(["Campanha A", "TOTAL"]);
  // O cartão da campanha desmarcada continua na tela, para poder marcar de novo.
  expect(caixa("Campanha B").closest("li")!.textContent).toContain("Capturados30");

  fireEvent.click(screen.getByRole("button", { name: "Marcar todas" }));
  expect(placar("Leads capturados")).toContain("80");
  expect(screen.queryByText(/Mostrando/)).toBeNull();
});

it("troca o período pelos atalhos e pelo mês", async () => {
  api.consultar.mockResolvedValue(resposta());
  montar(<MimoPerformanceAds />);
  await screen.findByRole("table", { name: /Funil/ });
  expect(screen.queryByRole("button", { name: "Hoje" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Últimos 7 dias" }));
  await waitFor(() => expect(api.consultar).toHaveBeenLastCalledWith({ data: { periodo: "semana" } }));
  fireEvent.change(screen.getByLabelText("Escolher um mês"), { target: { value: "2026-11" } });
  await waitFor(() => expect(api.consultar).toHaveBeenLastCalledWith({ data: { competencia: "2026-11-01" } }));
  expect(screen.getByRole("button", { name: "Últimos 7 dias" }).getAttribute("aria-pressed")).toBe("false");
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
  const funil = screen.getByRole("table", { name: /Funil/ });
  expect(celulas(linhaDe(funil, "Leads capturados"))[2]).toBe("—");
  expect(screen.queryByRole("table", { name: /por campanha/ })).toBeNull();
  cleanup();

  api.consultar.mockResolvedValue(resposta({ campanhas: [] }));
  montar(<MimoPerformanceAds />);
  expect((await screen.findByRole("alert")).textContent).toMatch(/Nenhuma campanha captada tem dados do Meta Ads/);
  expect(screen.queryByText("TOTAL")).toBeNull();
  cleanup();

  api.consultar.mockResolvedValue(resposta({ campanhas: null, periodo: null }));
  montar(<MimoPerformanceAds />);
  expect(await screen.findByText("Sem dias fechados neste mês")).toBeTruthy();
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
  expect(screen.getByRole("table", { name: /Funil/ })).toBeTruthy();
});
