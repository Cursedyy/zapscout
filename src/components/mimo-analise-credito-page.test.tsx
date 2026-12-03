// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { MimoAnaliseCreditoPage } from "./mimo-analise-credito-page";
import { MimoCreditoConsulta } from "./mimo-credito-consulta";

// Somente dados sintéticos.
const CNPJ = "11222333000181";
const api = vi.hoisted(() => ({
  listar: vi.fn(),
  historico: vi.fn(),
  consultar: vi.fn(),
  preVenda: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    children,
  }: {
    to: string;
    search: { documento: string };
    children: ReactNode;
  }) => <a href={`${to}?documento=${search.documento}`}>{children}</a>,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/mimo-credito.functions", () => ({ consultarCreditoMimo: api.consultar }));
vi.mock("@/lib/mimo-credito-fontes.functions", () => ({ consultarPreVendaMimo: api.preVenda }));
vi.mock("@/lib/mimo-credito-fontes-pdf", () => ({
  pdfConsultaPreVenda: async () => new Blob(["%PDF-1.4 sintetico"], { type: "application/pdf" }),
}));
vi.mock("@/lib/mimo-credito-historico.functions", () => ({
  listarAnalisesCreditoMimo: api.listar,
  historicoCreditoClienteMimo: api.historico,
  prepararAnexoCreditoMimo: vi.fn(),
  registrarAnaliseCreditoMimo: vi.fn(),
  decidirAnaliseCreditoMimo: vi.fn(),
  anularAnaliseCreditoMimo: vi.fn(),
  baixarAnexoCreditoMimo: vi.fn(),
}));

const renderizar = (no: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {no}
    </QueryClientProvider>,
  );
afterEach(cleanup);

const analise = {
  id: "30000000-0000-4000-8000-000000000001",
  documento: CNPJ,
  cliente_nome: "Mercado Sintético Ltda",
  arquivo_nome: "consulta.pdf",
  arquivo_mime: "application/pdf",
  arquivo_tamanho: 100,
  observacao: null,
  registrado_por_nome: "Pessoa vendedora",
  registrado_em: "2026-12-01T13:00:00Z",
  versao: 1,
  decisao: "aguardando_decisao",
  limite_centavos: null,
  condicao: null,
  decidido_por_nome: null,
  decidido_em: null,
  anulada_motivo: null,
  anulada_por_nome: null,
  anulada_em: null,
  eventos: [],
};

it("avisa que a migração 0077 está pendente em vez de quebrar", async () => {
  api.listar.mockResolvedValue({
    pendente: true,
    mensagem: "Ainda não ativado (migração 0077 pendente).",
  });
  renderizar(<MimoAnaliseCreditoPage onDocumento={vi.fn()} />);
  expect(await screen.findByText(/migração 0077 pendente/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Anexar análise/ })).toBeNull();
});

it("vendedor vê o histórico sem ações de decisão e anexa só aguardando decisão", async () => {
  api.listar.mockResolvedValue({ pendente: false, podeDecidir: false, clientes: [] });
  api.historico.mockResolvedValue({
    pendente: false,
    podeDecidir: false,
    documento: CNPJ,
    analises: [analise],
  });
  renderizar(<MimoAnaliseCreditoPage documento={CNPJ} onDocumento={vi.fn()} />);
  expect(await screen.findByRole("heading", { name: /Mercado Sintético Ltda/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Registrar decisão|Anular/ })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Anexar análise" }));
  expect(screen.getByText(/aguardando decisão/)).toBeTruthy();
  expect(screen.queryByLabelText("Decisão")).toBeNull();
});

it("gestão vê decidir e anular; lista filtra por nome", async () => {
  api.listar.mockResolvedValue({
    pendente: false,
    podeDecidir: true,
    clientes: [
      {
        documento: CNPJ,
        nome: "Mercado Sintético Ltda",
        analises: 1,
        ultimaAnaliseEm: analise.registrado_em,
        ultima: {
          decisao: "aprovado",
          limite_centavos: 500000,
          decidido_em: null,
          registrado_em: analise.registrado_em,
        },
      },
    ],
  });
  const abrir = vi.fn();
  renderizar(<MimoAnaliseCreditoPage onDocumento={abrir} />);
  const linha = await screen.findByRole("button", { name: /Mercado Sintético Ltda/ });
  expect(linha.textContent).toMatch(/Aprovado/);
  await userEvent.type(screen.getByPlaceholderText("Buscar por CNPJ/CPF ou nome"), "outro");
  expect(screen.getByText("Nenhum cliente encontrado.")).toBeTruthy();
  await userEvent.clear(screen.getByPlaceholderText("Buscar por CNPJ/CPF ou nome"));
  await userEvent.click(screen.getByRole("button", { name: /Mercado Sintético Ltda/ }));
  expect(abrir).toHaveBeenCalledWith(CNPJ);

  cleanup();
  api.historico.mockResolvedValue({
    pendente: false,
    podeDecidir: true,
    documento: CNPJ,
    analises: [analise],
  });
  renderizar(<MimoAnaliseCreditoPage documento={CNPJ} onDocumento={vi.fn()} />);
  expect(await screen.findByRole("button", { name: /Registrar decisão/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Anular/ })).toBeTruthy();
});

it("consulta de crédito da Inadimplência leva ao histórico do CNPJ consultado", async () => {
  api.consultar.mockResolvedValue({ disponivel: true, encontrado: false });
  renderizar(<MimoCreditoConsulta />);
  await userEvent.type(screen.getByPlaceholderText("00.000.000/0000-00"), "11.222.333/0001-81");
  await userEvent.click(screen.getByRole("button", { name: /Consultar crédito/ }));
  await waitFor(() =>
    expect(screen.getByRole("link", { name: /histórico de análises/ }).getAttribute("href")).toBe(
      `/mimo/analise-credito?documento=${CNPJ}`,
    ),
  );
});

it("consulta antes da venda mostra o parecer e leva o PDF para o registro da análise", async () => {
  api.listar.mockResolvedValue({ pendente: false, podeDecidir: true, clientes: [] });
  api.preVenda.mockResolvedValue({
    documento: CNPJ,
    consultadoEm: "2026-12-03T15:00:00.000Z",
    receita: { estado: "erro", motivo: "CNPJ não encontrado na Receita Federal." },
    biro: null,
    podeConsultarBiro: true,
    biroConfigurado: true,
    pgfn: null,
    omie: null,
    painel: {
      estado: "ok",
      dados: {
        pedidos: 0,
        comprados: 0,
        valorComprado: 0,
        cancelados: 0,
        emAndamento: 0,
        ultimos: [],
      },
    },
    parecer: {
      nivel: "alto",
      primeiraCompra: true,
      sinais: [{ nivel: "alto", fonte: "Receita Federal", texto: "Empresa sintética inativa." }],
      recomendacao: { titulo: "Vender só com Pix ou cartão", texto: "Texto sintético." },
    },
  });
  const user = userEvent.setup();
  renderizar(<MimoAnaliseCreditoPage onDocumento={vi.fn()} />);
  await user.type(await screen.findByLabelText("CNPJ ou CPF"), "11.222.333/0001-81");
  await user.type(screen.getByLabelText(/Valor do pedido/), "3.500,00");
  await user.click(screen.getByRole("button", { name: /^Consultar$/ }));
  await waitFor(() =>
    expect(api.preVenda).toHaveBeenCalledWith({
      data: { documento: CNPJ, valor: 350000, cepEntrega: null, biro: false },
    }),
  );
  expect(await screen.findByText("Vender só com Pix ou cartão")).toBeTruthy();
  expect(screen.getByText(/Empresa sintética inativa/)).toBeTruthy();
  expect(screen.getByText(/CNPJ não encontrado na Receita Federal/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: /Salvar no histórico/ }));
  expect(await screen.findByText(/PDF da consulta antes da venda já anexado/)).toBeTruthy();
  expect((screen.getByLabelText(/Observação de quem anexa/) as HTMLTextAreaElement).value).toMatch(
    /Risco alto/,
  );
});

it("consulta antes da venda recusa CEP incompleto sem chamar o servidor", async () => {
  api.listar.mockResolvedValue({ pendente: false, podeDecidir: false, clientes: [] });
  api.preVenda.mockClear();
  const user = userEvent.setup();
  renderizar(<MimoAnaliseCreditoPage onDocumento={vi.fn()} />);
  await user.type(await screen.findByLabelText("CNPJ ou CPF"), CNPJ);
  await user.type(screen.getByLabelText(/CEP de entrega/), "9601");
  await user.click(screen.getByRole("button", { name: /^Consultar$/ }));
  expect(await screen.findByText(/CEP de entrega precisa ter 8 dígitos/)).toBeTruthy();
  expect(api.preVenda).not.toHaveBeenCalled();
});

it("birô só é consultado depois de confirmar a consulta paga, com o mesmo pedido", async () => {
  api.listar.mockResolvedValue({ pendente: false, podeDecidir: true, clientes: [] });
  const base = {
    documento: CNPJ,
    consultadoEm: "2026-12-03T15:00:00.000Z",
    receita: null,
    pgfn: null,
    omie: null,
    painel: { estado: "erro", motivo: "sintético" },
    biro: null,
    podeConsultarBiro: true,
    biroConfigurado: true,
    parecer: {
      nivel: "baixo",
      primeiraCompra: null,
      sinais: [],
      recomendacao: { titulo: "Consulte o birô antes de liberar boleto", texto: "Texto." },
    },
  };
  api.preVenda.mockReset();
  api.preVenda.mockResolvedValueOnce(base).mockResolvedValueOnce({
    ...base,
    biro: {
      estado: "ok",
      dados: {
        fonte: "Direct Data · QUOD",
        score: 432,
        faixaScore: "Alto índice de inadimplência",
        motivosScore: [],
        totalPendencias: null,
        negativacoes: [{ credor: "CREDOR SINTETICO", motivo: "", valor: 10_000, data: null }],
        protestos: { quantidade: 0, valor: null, cartorios: [] },
        acoesJudiciais: 0,
        recuperacaoFalencia: 0,
        chequesSemFundo: 0,
      },
    },
  });
  const user = userEvent.setup();
  renderizar(<MimoAnaliseCreditoPage onDocumento={vi.fn()} />);
  await user.type(await screen.findByLabelText("CNPJ ou CPF"), CNPJ);
  await user.click(screen.getByRole("button", { name: /^Consultar$/ }));
  await user.click(await screen.findByRole("button", { name: /Consultar birô · R\$\s*6,99/ }));
  expect(api.preVenda).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Confirmar consulta paga" }));
  await waitFor(() =>
    expect(api.preVenda).toHaveBeenLastCalledWith({
      data: { documento: CNPJ, valor: null, cepEntrega: null, biro: true },
    }),
  );
  expect(await screen.findByText("432")).toBeTruthy();
  expect(screen.getByText(/CREDOR SINTETICO/)).toBeTruthy();
});
