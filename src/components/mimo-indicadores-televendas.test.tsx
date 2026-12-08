// @vitest-environment happy-dom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { diasDaCompetencia } from "@/lib/mimo-indicadores";
import { MimoIndicadoresTelevendas } from "./mimo-indicadores-televendas";

const api = vi.hoisted(() => ({ consultar: vi.fn(), salvar: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-indicadores.functions", () => ({ indicadoresTelevendasMimo: api.consultar }));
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

const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const resposta = (competencia: string, metas = {}) => ({
  permitido: true,
  competencia,
  hoje,
  temVendas: true,
  avisos: [],
  metas: { competencia, metas, versao: 2, herdadaDe: null, migracaoPendente: false, podeEditar: true },
  dias: diasDaCompetencia(competencia).map((data, i) => ({
    data,
    util: true,
    faturamentoOrcado: 100000,
    faturamentoRealizado: i === 0 ? 250000 : 0,
    investimento: i === 0 ? 12345 : 0,
    clientes: i === 0 ? 2 : 0,
    capturados: i === 0 ? 40 : 0,
    qualificados: i === 0 ? 10 : 0,
    convertidos: i === 0 ? 2 : 0,
  })),
});

it("mostra a tabela diária com totais por semana e do mês, e troca para leads", async () => {
  api.consultar.mockImplementation(({ data }: { data: { competencia: string } }) =>
    Promise.resolve(resposta(data.competencia, { tv_capturados_dia: 80 })),
  );
  montar(<MimoIndicadoresTelevendas />);
  const total = (await screen.findByText("Total do mês")).closest("tr")!;
  expect(within(total).getByText("2.500,00")).toBeTruthy(); // faturamento realizado
  expect(within(total).getByText("123,45")).toBeTruthy(); // investimento
  expect(within(total).getByText("1.250,00")).toBeTruthy(); // ticket médio
  expect(screen.getByText("Total · S1")).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Ticket méd." })).toBeTruthy();

  fireEvent.click(screen.getByRole("tab", { name: "Leads" }));
  const leads = screen.getByText("Total do mês").closest("tr")!;
  expect(within(leads).getByText("5%")).toBeTruthy(); // conversão 2 ÷ 40
  expect(within(leads).getByText("25%")).toBeTruthy(); // qualificação 10 ÷ 40
  expect(within(leads).getByText("20%")).toBeTruthy(); // fechamento 2 ÷ 10
  expect(screen.getByRole("columnheader", { name: "Capturado" })).toBeTruthy();
});

it("o consolidado do ano lê um mês por linha", async () => {
  api.consultar.mockImplementation(({ data }: { data: { competencia: string } }) =>
    Promise.resolve(resposta(data.competencia)),
  );
  montar(<MimoIndicadoresTelevendas />);
  await screen.findByText("Total do mês");
  fireEvent.click(screen.getByRole("tab", { name: "Consolidado do ano" }));
  await waitFor(() => expect(api.consultar).toHaveBeenCalledTimes(12));
  expect(await screen.findByRole("columnheader", { name: "Mês" })).toBeTruthy();
  expect(screen.getAllByRole("row")).toHaveLength(2 + 12);
});

it("salva as metas do painel com a versão lida", async () => {
  api.consultar.mockImplementation(({ data }: { data: { competencia: string } }) =>
    Promise.resolve(resposta(data.competencia, { tv_investimento_dia: 10000 })),
  );
  api.salvar.mockResolvedValue({});
  montar(<MimoIndicadoresTelevendas />);
  fireEvent.click(await screen.findByRole("button", { name: "Metas" }));
  const campo = screen.getByLabelText(/Investimento por dia/) as HTMLInputElement;
  expect(campo.value).toBe("100,00");
  fireEvent.change(campo, { target: { value: "150" } });
  fireEvent.change(screen.getByLabelText(/Leads capturados por dia/), { target: { value: "80" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar metas" }));
  await waitFor(() => expect(api.salvar).toHaveBeenCalled());
  expect(api.salvar.mock.calls[0][0].data).toEqual({
    competencia: `${hoje.slice(0, 7)}-01`,
    versao: 2,
    metas: {
      tv_investimento_dia: 15000,
      tv_clientes_dia: null,
      tv_capturados_dia: 80,
      tv_qualificados_dia: null,
      tv_convertidos_dia: null,
    },
  });
});

it("não aparece para quem não é da gestão e avisa quando falta a migração das metas", async () => {
  api.consultar.mockResolvedValue({ permitido: false });
  const { container } = montar(<MimoIndicadoresTelevendas />);
  await waitFor(() => expect(container.querySelector("section")).toBeNull());
  cleanup();
  api.consultar.mockImplementation(({ data }: { data: { competencia: string } }) => {
    const r = resposta(data.competencia);
    return Promise.resolve({ ...r, metas: { ...r.metas, migracaoPendente: true, podeEditar: false } });
  });
  montar(<MimoIndicadoresTelevendas />);
  expect(await screen.findByText(/falta aplicar a migração de metas/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Metas" })).toBeNull();
});
