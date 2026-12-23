// @vitest-environment happy-dom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { diaComercial } from "@/lib/mimo-comercial";
import { MimoCanaisDashboard, MimoDashboardCanalPage } from "./mimo-dashboard-canal-page";

const api = vi.hoisted(() => ({ consultar: vi.fn(), metas: vi.fn(), salvar: vi.fn(), distribuidor: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...resto }: { to: string; children: ReactNode }) => (
    <a href={to} {...resto}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/mimo-vendas-canal.functions", () => ({
  consultarPedidosSite: api.consultar,
  consultarDistribuidorRegional: api.distribuidor,
}));
vi.mock("@/lib/mimo-metas-indicadores.functions", () => ({
  consultarMetasIndicadores: api.metas,
  salvarMetasIndicadores: api.salvar,
}));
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

it("a barra de canais leva a cada dashboard e marca o canal atual", () => {
  montar(<MimoCanaisDashboard atual="televendas" />);
  const links = screen.getAllByRole("link");
  expect(links.map((l) => l.textContent)).toEqual([
    "Tele Vendas",
    "Distribuidor Regional",
    "Site",
    "Mercado Livre",
    "TikTok",
    "Amazon",
  ]);
  expect(links[0].getAttribute("aria-current")).toBe("page");
  expect(links[2].getAttribute("href")).toBe("/mimo/canal-site");
});

// Valores sintéticos. Dois pedidos hoje (R$ 200,00) e as metas do mês devolvidas pelo servidor.
const agora = new Date().toISOString();
const hoje = diaComercial(agora);
const competencia = `${hoje.slice(0, 7)}-01`;
const diasDoMes = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)), 0)).getUTCDate();
const diaMes = `${hoje.slice(8)}/${hoje.slice(5, 7)}`;
const loja = () =>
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
const metasDoMes = (metas: Record<string, number> = {}, extra = {}) =>
  api.metas.mockResolvedValue({
    competencia,
    metas,
    versao: 7,
    herdadaDe: null,
    migracaoPendente: false,
    podeEditar: true,
    ...extra,
  });

it("Site mostra faturamento, pedidos e ticket médio dos pedidos pagos da loja", async () => {
  loja();
  metasDoMes();
  montar(<MimoDashboardCanalPage canal="site" />);
  expect(await screen.findByText("Conectado · Shopify")).toBeTruthy();
  expect(screen.getByText("Faturamento do site").nextElementSibling?.textContent).toMatch(/200,00/);
  expect(screen.getByText("Pedidos pagos").nextElementSibling?.textContent).toBe("2");
  // O cartão vem antes da coluna de mesmo nome da tabela.
  expect(screen.getAllByText("Ticket médio")[0].nextElementSibling?.textContent).toMatch(/100,00/);
  // Mês corrente e o mesmo trecho do mês anterior: duas leituras, nenhuma a mais.
  expect(api.consultar).toHaveBeenCalledTimes(2);
  expect(api.metas).toHaveBeenCalledWith({ data: { competencia } });
});

it("Site mostra a tabela da planilha com orçado, lançamentos do dia e razões recalculadas", async () => {
  loja();
  metasDoMes({
    site_faturamento_mes: diasDoMes * 10_000,
    [`site_investimento:${hoje}`]: 5_000,
    [`site_cliques:${hoje}`]: 80,
    [`site_visitas:${hoje}`]: 50,
    [`site_carrinho:${hoje}`]: 10,
    [`site_checkouts:${hoje}`]: 4,
  });
  montar(<MimoDashboardCanalPage canal="site" />);
  const total = (await screen.findByText("Total do mês")).closest("tr")!;
  await waitFor(() => expect(within(total).getByText("50,00")).toBeTruthy()); // investimento lançado
  expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
    "Data", "Faturamento · R$", "Mídia", "Funil do site", "Taxas", "Resultado",
    "Orçado", "Realizado", "Cob.%", "Delta", "Investimento", "Cliques no link", "Visitas",
    "Adição ao carrinho", "Checkouts iniciados", "Pedidos concluídos", "Tx Conversão",
    "Conversão do checkout", "Tx adição ao carrinho", "CPA", "Ticket médio", "ROI simplificado", "ROAS",
  ]);
  const celulas = [...total.querySelectorAll("td")].map((c) => c.textContent);
  expect(celulas).toEqual([
    (diasDoMes * 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }), // orçado = meta do mês
    "200,00",
    `${(200 / diasDoMes).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`,
    `−${((diasDoMes - 2) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`,
    "50,00", "80", "50", "10", "4", "2",
    "4%", "50%", "20%", // pedidos ÷ visitas, pedidos ÷ checkouts, carrinho ÷ visitas
    "25,00", "100,00", "300%", "4,00", // CPA, ticket, ROI, ROAS
  ]);
  expect(screen.getByText("Total · S1")).toBeTruthy();
  // Um dia por linha, mais os totais das semanas e os dois cabeçalhos e o total do mês.
  const semanas = screen.getAllByText(/^Total · S\d$/).length;
  expect(screen.getAllByRole("row")).toHaveLength(2 + diasDoMes + semanas + 1);
  // Só os dias até hoje podem receber lançamento.
  expect(screen.getAllByRole("button", { name: /^Lançar dados de / })).toHaveLength(Number(hoje.slice(8)));
  expect(screen.getByText("De onde vem cada número")).toBeTruthy();
});

it("Site sem meta e sem lançamento mostra travessão no orçado e nas razões que dependem deles", async () => {
  loja();
  metasDoMes();
  montar(<MimoDashboardCanalPage canal="site" />);
  const total = (await screen.findByText("Total do mês")).closest("tr")!;
  expect([...total.querySelectorAll("td")].map((c) => c.textContent)).toEqual([
    "—", "200,00", "—", "—", "—", "—", "—", "—", "—", "2", "—", "—", "—", "—", "100,00", "—", "—",
  ]);
});

it("lança os dados de um dia gravando só as chaves daquele dia com a versão lida", async () => {
  loja();
  metasDoMes({ site_faturamento_mes: 100_000, [`site_visitas:${hoje}`]: 50 });
  api.salvar.mockResolvedValue({});
  montar(<MimoDashboardCanalPage canal="site" />);
  fireEvent.click(await screen.findByRole("button", { name: `Lançar dados de ${diaMes}` }));
  expect(screen.getByRole("dialog").textContent).toContain("Lançar dados do dia");
  const visitas = screen.getByLabelText("Visitas") as HTMLInputElement;
  expect(visitas.value).toBe("50");
  fireEvent.change(visitas, { target: { value: "1.250" } });
  fireEvent.change(screen.getByLabelText("Investimento"), { target: { value: "150,5" } });
  fireEvent.change(screen.getByLabelText("Checkouts iniciados"), { target: { value: "2,5" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar lançamento" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Confira "Checkouts iniciados"/);
  expect(api.salvar).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Checkouts iniciados"), { target: { value: "12" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar lançamento" }));
  await waitFor(() => expect(api.salvar).toHaveBeenCalledTimes(1));
  expect(api.salvar.mock.calls[0][0].data).toEqual({
    competencia,
    versao: 7,
    metas: {
      [`site_investimento:${hoje}`]: 15_050,
      [`site_cliques:${hoje}`]: null,
      [`site_visitas:${hoje}`]: 1_250,
      [`site_carrinho:${hoje}`]: null,
      [`site_checkouts:${hoje}`]: 12,
    },
  });
  // Fecha o diálogo e lê as metas de novo para atualizar a tabela.
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(api.metas).toHaveBeenCalledTimes(2));
});

it("mostra a mensagem do servidor quando a versão das metas mudou e mantém o diálogo aberto", async () => {
  loja();
  metasDoMes();
  api.salvar.mockRejectedValue(Error("Outra pessoa alterou as metas deste mês. Feche, confira os valores e tente de novo."));
  montar(<MimoDashboardCanalPage canal="site" />);
  fireEvent.click(await screen.findByRole("button", { name: `Lançar dados de ${diaMes}` }));
  fireEvent.change(screen.getByLabelText("Cliques no link"), { target: { value: "30" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar lançamento" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Outra pessoa alterou as metas deste mês/);
  expect(screen.getByRole("dialog")).toBeTruthy();
  // A leitura é refeita, mas o diálogo aberto continua com a versão que ele leu.
  await waitFor(() => expect(api.metas).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: "Salvar lançamento" }));
  await waitFor(() => expect(api.salvar).toHaveBeenCalledTimes(2));
  expect(api.salvar.mock.calls[1][0].data.versao).toBe(7);
});

it("com a migração de metas pendente mostra só o que é automático, com aviso e sem lançar", async () => {
  loja();
  metasDoMes({}, { migracaoPendente: true, podeEditar: false });
  montar(<MimoDashboardCanalPage canal="site" />);
  expect(await screen.findByText(/dependem da\s+migração de metas dos indicadores/)).toBeTruthy();
  const total = screen.getByText("Total do mês").closest("tr")!;
  expect(within(total).getByText("200,00")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Lançar dados de / })).toBeNull();
  expect(screen.queryByRole("button", { name: "Metas" })).toBeNull();
});

it("quem só lê as metas vê a tabela sem os botões de lançar", async () => {
  loja();
  metasDoMes({ site_faturamento_mes: 100_000 }, { podeEditar: false });
  montar(<MimoDashboardCanalPage canal="site" />);
  const total = (await screen.findByText("Total do mês")).closest("tr")!;
  await waitFor(() => expect(within(total).getByText("1.000,00")).toBeTruthy());
  expect(screen.queryByRole("button", { name: /^Lançar dados de / })).toBeNull();
});

it("canal sem integração explica o que falta e não mostra números", () => {
  montar(<MimoDashboardCanalPage canal="amazon" />);
  expect(screen.getByText(/Amazon ainda não\s+está conectado ao painel/)).toBeTruthy();
  expect(screen.queryByText("Faturamento do site")).toBeNull();
  expect(api.consultar).not.toHaveBeenCalled();
});

it("Distribuidor Regional mostra indicadores, distribuidores por estado e a tabela, avisando preço acima do normal", async () => {
  api.distribuidor.mockResolvedValue({
    pedidos: [
      { id: "1", leadId: "l1", cliente: "Distribuidora Sintética", uf: "PR", valor: 600_000, criadoEm: agora },
    ],
    precos: [
      { codigo: "A", nome: "Produto A", unidade: "Unidade", normal: 1000, distribuidor: 900, vendavel: true },
      { codigo: "B", nome: "Produto B", unidade: "Unidade", normal: 1000, distribuidor: 1100, vendavel: true },
      { codigo: "C", nome: "Produto C", unidade: "", normal: null, distribuidor: 500, vendavel: false },
    ],
  });
  montar(<MimoDashboardCanalPage canal="distribuidor_regional" />);
  const lista = await screen.findByRole("region", { name: "Distribuidores por estado" });
  expect(within(lista).getByText("Distribuidora Sintética").closest("tr")?.textContent).toContain("PR");
  const tabela = screen.getByRole("region", { name: "Tabela comercial" });
  const situacao = (nome: string) => within(tabela).getByText(nome).closest("tr")?.textContent;
  expect(situacao("Produto A")).toContain("À venda");
  expect(situacao("Produto B")).toContain("Mais caro que o normal");
  expect(situacao("Produto C")).toContain("Indisponível para venda");
});
