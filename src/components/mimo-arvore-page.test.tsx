// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { CANAIS_ARVORE, MODELO_ARVORE, arvoreSchema, type Arvore } from "@/lib/mimo-arvore";
import { MimoArvorePage } from "./mimo-arvore-page";

const f = vi.hoisted(() => ({
  carregar: vi.fn(),
  salvar: vi.fn(),
  importar: vi.fn(),
  arquivo: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-arvore.functions", () => ({
  carregarArvoreMimo: f.carregar,
  salvarArvoreMimo: f.salvar,
  importarArvoreMimo: f.importar,
}));
vi.mock("@/lib/mimo-arvore-planilha", () => ({ importarArquivoArvore: f.arquivo }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// Dados fictícios.
const arvore = (preco: string): Arvore =>
  arvoreSchema.parse({
    modelo: MODELO_ARVORE,
    nome: "Arvore_Teste",
    canais: CANAIS_ARVORE.map((canal) => ({
      canal,
      impostos: "0.1",
      fidc: "0",
      logistica: "0.1",
      comissao: "0.05",
      rsnf: "0.05",
      outros: "0",
    })),
    linhas: CANAIS_ARVORE.map((canal) => ({
      codigo: "X001",
      produto: "PRODUTO TESTE",
      canal,
      custo: "2",
      preco,
      sugerido: null,
      observacao: "",
    })),
    formacao: {
      uf: "",
      cliente: "",
      varejoDireto: { modo: "markup", taxa: "0.5" },
      distribuidor: { modo: "markup", taxa: "0.5" },
      varejoIndireto: { modo: "markup", taxa: "0.5" },
    },
  });
const carregado = (dados: Arvore | null, legado = false) => ({
  id: dados || legado ? "30000000-0000-4000-8000-000000000001" : null,
  versao: dados || legado ? 3 : 0,
  atualizadoEm: "2026-11-30T12:00:00Z",
  legado,
  dados,
  historico: [],
});
const montar = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MimoArvorePage />
    </QueryClientProvider>,
  );

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("sem base, pede a planilha e só grava depois da prévia", async () => {
  f.carregar.mockResolvedValue(carregado(null, true));
  f.arquivo.mockResolvedValue({ erros: [], dados: arvore("4") });
  f.importar.mockResolvedValue({ id: "x" });
  montar();
  await screen.findByText("Comece importando a planilha");
  expect(screen.getByText(/modelo antigo/)).toBeTruthy();
  const input = screen.getByLabelText("Planilha da Árvore Comercial");
  fireEvent.change(input, { target: { files: [new File(["x"], "Arvore_Teste.xlsx")] } });
  const dialogo = await screen.findByRole("dialog");
  expect(within(dialogo).getByText("Conferir importação")).toBeTruthy();
  expect(f.importar).not.toHaveBeenCalled();
  fireEvent.click(within(dialogo).getByText("Confirmar importação"));
  await waitFor(() => expect(f.importar).toHaveBeenCalledTimes(1));
  expect(f.importar.mock.calls[0][0].data).toMatchObject({
    id: "30000000-0000-4000-8000-000000000001",
    versao: 3,
    arquivo: "Arvore_Teste.xlsx",
  });
});

it("mostra os erros da planilha sem abrir a prévia", async () => {
  f.carregar.mockResolvedValue(carregado(null));
  f.arquivo.mockResolvedValue({
    erros: ["PARAMETROS CANAL: faltam os canais TikTok Shop."],
    dados: null,
  });
  montar();
  await screen.findByText("Comece importando a planilha");
  fireEvent.change(screen.getByLabelText("Planilha da Árvore Comercial"), {
    target: { files: [new File(["x"], "outra.xlsx")] },
  });
  expect(await screen.findByText(/faltam os canais TikTok Shop/)).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("edita o preço, recalcula a margem e salva a versão aberta", async () => {
  f.carregar.mockResolvedValue(carregado(arvore("4")));
  f.salvar.mockResolvedValue({ id: "x" });
  montar();
  // Preço 4, custo 2, variáveis 30% → margem 0,80 (20%).
  const tabela = await screen.findByRole("table", { name: /Venda Direta/ });
  expect(within(tabela).getByText("20,0%")).toBeTruthy();
  expect(screen.queryByText("Salvar alterações")).toBeNull();
  const preco = screen.getByLabelText("Preço MiMo X001");
  fireEvent.change(preco, { target: { value: "5" } });
  fireEvent.blur(preco);
  // 5 − 2 − 1,5 = 1,5 → 30%.
  expect(await within(tabela).findByText("30,0%")).toBeTruthy();
  expect(screen.getByText(/alterações não salvas/)).toBeTruthy();
  fireEvent.click(screen.getByText("Salvar alterações"));
  await waitFor(() => expect(f.salvar).toHaveBeenCalledTimes(1));
  const enviado = f.salvar.mock.calls[0][0].data;
  expect(enviado.versao).toBe(3);
  expect(
    enviado.dados.linhas.find((l: { canal: string }) => l.canal === "Venda Direta").preco,
  ).toBe("5");
});
