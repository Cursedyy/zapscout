// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ consultar: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-sales-performance.functions", () => ({ funilPeriodosMimo: api.consultar }));
vi.mock("@/lib/mimo-vendas-mensais.functions", () => ({ consultarVendasMensais: vi.fn() }));
vi.mock("@/lib/mimo-whatsapp-parado.functions", () => ({ whatsappsParadosMimo: async () => [] }));
vi.mock("@/lib/mimo-metas-indicadores.functions", () => ({ salvarMetasIndicadores: vi.fn() }));
import { MimoSalesPerformance } from "./mimo-sales-performance";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const contagem = {
  leads: 50,
  contatos: 10,
  contatosNoPainel: 10,
  respostas: 5,
  qualificados: 20,
  visitasAgendadas: 1,
  visitasRealizadas: 0,
  propostas: 9,
  convertidos: 4,
  recompras: 0,
  valorPedidos: 400000,
  cicloDias: 3,
};
const dia10 = {
  periodo: { inicio: "2026-12-10", fim: "2026-12-10" },
  atual: contagem,
  historico: { ...contagem, leads: 6000 },
  metas: {
    competencia: "2026-12-01",
    metas: { tv_capturados_dia: 100, tv_propostas_dia: 10, tv_convertidos_dia: 4 },
    versao: 1,
    herdadaDe: null,
    migracaoPendente: false,
    podeEditar: true,
  },
};
const responder = (ontem: object, mes: object = dia10) => ({
  permitido: true,
  negociacao: { quantidade: 2, valor: 150000 },
  periodos: { hoje: dia10, ontem, semana: dia10, mes },
});
const montar = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MimoSalesPerformance />
    </QueryClientProvider>,
  );

it("mostra histórico, meta, realizado, atingimento e status de cada etapa", async () => {
  api.consultar.mockResolvedValue(responder(dia10));
  montar();
  const linha = async (nome: RegExp) => within(await screen.findByRole("row", { name: nome }));
  const leads = await linha(/Leads recebidos/);
  for (const t of ["100/dia", "100", "50", "50%", "Crítico"])
    expect(leads.getByText(t)).toBeTruthy();
  expect((await linha(/Propostas montadas/)).getByText("Atenção")).toBeTruthy();
  expect((await linha(/Leads convertidos/)).getByText("OK")).toBeTruthy();
  expect((await linha(/Recompras/)).getByText("Sem meta")).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Meta" })).toBeTruthy();
  expect(screen.queryByText(/Desafio/)).toBeNull();
  expect(screen.getByText(/^meta: 30%/)).toBeTruthy();
  expect(screen.getByText(/^meta: 10%/)).toBeTruthy();
});

it("troca de período na hora, sem consultar de novo", async () => {
  api.consultar.mockResolvedValue(
    responder(dia10, { ...dia10, atual: { ...contagem, leads: 777 } }),
  );
  montar();
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Mês até ontem" }));
  expect(
    within(screen.getByRole("row", { name: /Leads recebidos/ })).getByText("777"),
  ).toBeTruthy();
  expect(api.consultar).toHaveBeenCalledTimes(1);
});

it("com dados de mais de um minuto, troca na hora e atualiza por trás", async () => {
  api.consultar.mockResolvedValue(responder(dia10));
  montar();
  await screen.findByRole("table");
  const agora = Date.now();
  const relogio = vi.spyOn(Date, "now").mockReturnValue(agora + 61_000);
  fireEvent.click(screen.getByRole("button", { name: "Hoje" }));
  fireEvent.click(screen.getByRole("button", { name: "Mês até ontem" }));
  relogio.mockRestore();
  expect(screen.getByRole("table")).toBeTruthy();
  await waitFor(() => expect(api.consultar.mock.calls.length).toBeGreaterThan(1));
});

it("com mais de um dia, mostra também a média por dia no realizado", async () => {
  api.consultar.mockResolvedValue(
    responder({
      ...dia10,
      periodo: { inicio: "2026-12-11", fim: "2026-12-13" },
      atual: { ...contagem, leads: 120, contatos: 7 },
    }),
  );
  montar();
  const leads = within(await screen.findByRole("row", { name: /Leads recebidos/ }));
  expect(leads.getByText("120")).toBeTruthy();
  expect(leads.getByText("40/dia")).toBeTruthy();
  const contatos = within(screen.getByRole("row", { name: /Contatos da equipe/ }));
  expect(contatos.queryByText("7/dia")).toBeNull();
});

it("mostra o erro e não números vazios quando a leitura falha", async () => {
  api.consultar.mockRejectedValue(new Error("Não foi possível carregar o funil. Tente novamente."));
  montar();
  expect((await screen.findByRole("alert")).textContent).toMatch(/carregar o funil/);
  expect(screen.queryByRole("table")).toBeNull();
});
