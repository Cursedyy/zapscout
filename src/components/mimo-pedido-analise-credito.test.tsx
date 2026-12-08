// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AnaliseCreditoDoPedido } from "./mimo-pedido-analise-credito";

// Somente dados sintéticos.
const CNPJ = "11222333000181";
const api = vi.hoisted(() => ({ historico: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, search, children }: { to: string; search: { documento: string }; children: ReactNode }) => (
    <a href={`${to}?documento=${search.documento}`}>{children}</a>
  ),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/mimo-credito.functions", () => ({ consultarCreditoMimo: vi.fn() }));
vi.mock("@/lib/mimo-credito-fontes.functions", () => ({ consultarPreVendaMimo: vi.fn() }));
vi.mock("@/lib/mimo-credito-fontes-pdf", () => ({ pdfConsultaPreVenda: vi.fn() }));
vi.mock("@/lib/mimo-credito-historico.functions", () => ({
  listarAnalisesCreditoMimo: vi.fn(),
  historicoCreditoClienteMimo: api.historico,
  solicitarCreditoMimo: vi.fn(),
  listarSolicitacoesCreditoMimo: vi.fn(),
  atenderSolicitacaoCreditoMimo: vi.fn(),
  prepararAnexoCreditoMimo: vi.fn(),
  registrarAnaliseCreditoMimo: vi.fn(),
  decidirAnaliseCreditoMimo: vi.fn(),
  anularAnaliseCreditoMimo: vi.fn(),
  baixarAnexoCreditoMimo: vi.fn(),
}));

const renderizar = (no: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {no}
    </QueryClientProvider>,
  );
beforeEach(() => api.historico.mockReset());
afterEach(cleanup);

const analise = {
  id: "30000000-0000-4000-8000-000000000001",
  documento: CNPJ,
  cliente_nome: "Mercado Sintético Ltda",
  arquivo_nome: "consulta.pdf",
  arquivo_mime: "application/pdf",
  arquivo_tamanho: 100,
  observacao: null,
  registrado_por_nome: "Pessoa do financeiro",
  registrado_em: "2026-12-01T13:00:00Z",
  versao: 1,
  decisao: "aprovado",
  limite_centavos: 500000,
  condicao: null,
  decidido_por_nome: "Pessoa do financeiro",
  decidido_em: "2026-12-01T14:00:00Z",
  anulada_motivo: null,
  anulada_por_nome: null,
  anulada_em: null,
  eventos: [],
};

it("sem CNPJ/CPF válido pede o documento e não consulta nada", () => {
  renderizar(<AnaliseCreditoDoPedido papel="gestor" documento="" nome="Cliente" />);
  expect(screen.getByText(/Preencha um CNPJ ou CPF válido/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Anexar PDF/ })).toBeNull();
  expect(api.historico).not.toHaveBeenCalled();
});

it("abre o formulário de anexo já com o CNPJ e o nome do pedido", async () => {
  api.historico.mockResolvedValue({ pendente: false, podeDecidir: true, documento: CNPJ, analises: [] });
  renderizar(<AnaliseCreditoDoPedido papel="administrativo" documento="11.222.333/0001-81" nome="Mercado Sintético Ltda" />);
  expect(await screen.findByText(/Nenhuma análise de crédito anexada/)).toBeTruthy();
  expect(api.historico).toHaveBeenCalledWith({ data: { documento: CNPJ } });
  await userEvent.click(screen.getByRole("button", { name: /Anexar PDF da análise/ }));
  expect((screen.getByLabelText("Nome ou razão social") as HTMLInputElement).value).toBe("Mercado Sintético Ltda");
  expect((screen.getByLabelText("CNPJ ou CPF do cliente") as HTMLInputElement).value).toMatch(/11\.222\.333\/0001-81/);
  expect(screen.getByLabelText("Decisão")).toBeTruthy();
});

it("mostra a última análise anexada e o link para o histórico completo", async () => {
  api.historico.mockResolvedValue({
    pendente: false,
    podeDecidir: false,
    documento: CNPJ,
    analises: [analise, { ...analise, id: "30000000-0000-4000-8000-000000000002" }],
  });
  renderizar(<AnaliseCreditoDoPedido papel="administrativo" documento={CNPJ} nome="Cliente" />);
  expect(await screen.findByText(/consulta\.pdf/)).toBeTruthy();
  expect(screen.getByRole("link", { name: /Ver as 2 análises/ }).getAttribute("href")).toBe(
    `/mimo/analise-credito?documento=${CNPJ}`,
  );
});

it("marketing não vê o bloco", () => {
  const { container } = renderizar(<AnaliseCreditoDoPedido papel="marketing" documento={CNPJ} nome="Cliente" />);
  expect(container.textContent).toBe("");
  expect(api.historico).not.toHaveBeenCalled();
});

it("vendedor pede a análise de dentro do pedido, já preenchida", async () => {
  renderizar(
    <AnaliseCreditoDoPedido papel="vendedor" documento={CNPJ} nome="Cliente" contato="53 90000-0000" valorCentavos={250000} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Pedir análise ao financeiro" }));
  expect((screen.getByLabelText("Valor do pedido (R$)") as HTMLInputElement).value).toBe("2500,00");
  expect((screen.getByLabelText("Nome do cliente") as HTMLInputElement).value).toBe("Cliente");
  expect(api.historico).not.toHaveBeenCalled();
});
