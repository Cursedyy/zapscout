// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { montarEstoque } from "@/lib/mimo-estoque";
import { MimoEstoqueAba } from "./mimo-estoque-aba";

const api = vi.hoisted(() => ({
  estoque: vi.fn(),
  demandaMes: vi.fn(),
  referencia: vi.fn(),
  categorias: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-relatorios-omie.functions", () => ({
  relatorioEstoqueOmie: api.estoque,
  relatorioDemandaMesOmie: api.demandaMes,
  referenciaDemandaOmie: api.referencia,
  categoriasDemandaOmie: api.categorias,
}));

const resultado = () => ({
  ...montarEstoque(
    [
      {
        nCodProd: 1,
        cCodigo: "UN001",
        cDescricao: "BARRA SINTÉTICA - UNIDADE",
        nSaldo: 100,
        nCMC: 1.1,
        estoque_minimo: 200,
      },
      {
        nCodProd: 2,
        cCodigo: "DP001",
        cDescricao: "BARRA SINTÉTICA - DISPLAY",
        nSaldo: 4,
        nCMC: 16.5,
      },
      { nCodProd: 3, cCodigo: "PRD1", cDescricao: "FARINHA SINTÉTICA 20KG", nSaldo: 3, nCMC: 50 },
    ],
    [{ codigo: "M001", produto: "Barra sintética", custo: "1.29", preco: "3.49" }],
  ),
  data: "2026-12-01",
  lidos: 3,
  tabela: 1,
  omie: { situacao: "com_registros" as const, mensagem: null, totalRegistros: 3, totalPaginas: 1 },
});

function montar() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MimoEstoqueAba />
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("mostra quantidade, valor a custo e valor a preço da Venda Direta, com filtro e troca da base do custo", async () => {
  api.estoque.mockResolvedValue({ disponivel: true, resultado: resultado() });
  const user = userEvent.setup();
  montar();
  const tabela = await screen.findByRole("table", { name: "Posição de estoque" });
  expect(api.estoque.mock.calls[0][0].data.data).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  // Custo Omie: 110,00 + 66,00 + 150,00; venda: 349,00 + 209,40.
  expect(
    screen.getByText("Estoque a preço de custo (Omie)").nextElementSibling?.textContent,
  ).toMatch(/326,00/);
  expect(
    screen.getByText("Estoque a preço de venda (Venda Direta)").nextElementSibling?.textContent,
  ).toMatch(/558,40/);
  const display = within(tabela).getByText("BARRA SINTÉTICA - DISPLAY").closest("tr")!;
  expect(display.textContent).toMatch(/Display com 15/);
  expect(display.textContent).toMatch(/52,35/);
  expect(display.textContent).toMatch(/209,40/);
  expect(within(tabela).getByText("BARRA SINTÉTICA - UNIDADE").closest("tr")!.textContent).toMatch(
    /Abaixo/,
  );
  expect(within(tabela).getByText("FARINHA SINTÉTICA 20KG").closest("tr")!.textContent).toMatch(
    /Insumo\/outros/,
  );

  await user.selectOptions(screen.getByLabelText("Base do custo"), "arvore");
  // Árvore: 129,00 + 4 × 19,35; o insumo não tem custo na Árvore.
  expect(
    screen.getByText("Estoque a preço de custo (Árvore)").nextElementSibling?.textContent,
  ).toMatch(/206,40/);

  await user.selectOptions(screen.getByLabelText("Mostrar"), "minimo");
  expect(within(tabela).queryByText("FARINHA SINTÉTICA 20KG")).toBeNull();
  expect(within(tabela).getByText(/Totais do filtro \(1 itens\)/)).toBeTruthy();

  // A demanda espera o clique: abrir a aba e mexer nos filtros não lê as NF-e do Omie.
  expect(screen.getByRole("button", { name: "Calcular demanda" })).toBeTruthy();
  expect(api.demandaMes).not.toHaveBeenCalled();
  expect(api.referencia).not.toHaveBeenCalled();
});

it("mostra a mensagem do Omie quando a consulta é recusada, sem números", async () => {
  api.estoque.mockResolvedValue({
    disponivel: false,
    mensagem: "Integração Omie indisponível: teste.",
  });
  montar();
  expect(await screen.findByText("Integração Omie indisponível: teste.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});

it("distingue SemRegistros de lista vazia e mostra os totais do Omie", async () => {
  api.estoque.mockResolvedValueOnce({
    disponivel: true,
    resultado: {
      ...montarEstoque([], []),
      data: "2026-12-01",
      lidos: 0,
      tabela: 0,
      omie: {
        situacao: "sem_registros",
        mensagem: "Não existem registros para esta data.",
        totalRegistros: null,
        totalPaginas: null,
      },
    },
  });
  const primeira = montar();
  expect(
    await screen.findByText(
      /O Omie respondeu que não há registros.*Não existem registros para esta data/,
    ),
  ).toBeTruthy();
  primeira.unmount();

  api.estoque.mockResolvedValueOnce({
    disponivel: true,
    resultado: {
      ...montarEstoque([], []),
      data: "2026-12-01",
      lidos: 0,
      tabela: 0,
      omie: { situacao: "lista_vazia", mensagem: null, totalRegistros: 0, totalPaginas: 1 },
    },
  });
  montar();
  expect(await screen.findByText(/lista de estoque vazia \(0 registros em 1 página/)).toBeTruthy();
  expect(screen.getByText(/O Omie informou 0 registro.*1 página.*painel leu 0/)).toBeTruthy();
});
