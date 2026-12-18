// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { calcularMercado, produtosMercado, type FiltroMercado } from "@/lib/mimo-mercado";

const dados = {
  anoPof: 2018,
  anoPopulacao: 2026,
  kgPerCapita: {
    "104485": { "35": 0.5 },
    "4586": { "35": 0.1 },
    "4672": { "35": 0 },
    "104486": { "35": 0 },
    "4154": { "35": 3 },
    "4104": { "35": 4 },
    "104481": { "35": 0.3 },
  },
  municipios: [[3550308, "São Paulo", 10_000] as [number, string, number]],
};
const chamadas: FiltroMercado[] = [];
const buscarNovo = vi.hoisted(() => vi.fn());
const estudarNovo = vi.hoisted(() => vi.fn());
const catalogo = [
  {
    codigo: "T1",
    nome: "Geleia de uva 390 g",
    categoria: "Geleias",
    ativo: true,
    preco: 3900,
    pesoG: 390,
  },
  {
    codigo: "T2",
    nome: "Macarrão de letrinhas",
    categoria: "Macarrões",
    ativo: true,
    preco: 1000,
    pesoG: 200,
  },
  { codigo: "T3", nome: "Novidade secreta", categoria: "", ativo: true, preco: null, pesoG: null },
  { codigo: "T4", nome: "Bolo antigo", categoria: "Bolos", ativo: false, preco: 900, pesoG: 300 },
];
vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: { produtos?: boolean; novo?: boolean; estudo?: boolean }) =>
    fn.estudo
      ? estudarNovo
      : fn.novo
        ? buscarNovo
        : fn.produtos
          ? async () => produtosMercado(catalogo)
          : async ({ data }: { data: FiltroMercado }) => {
              chamadas.push(data);
              return calcularMercado(dados, data);
            },
}));
vi.mock("@/lib/mimo-mercado.functions", () => ({
  consultarMercadoMimo: {},
  produtosMercadoMimo: { produtos: true },
  buscarNovoProdutoMimo: { novo: true },
  estudarNovoProdutoMimo: { estudo: true },
}));

afterEach(() => {
  cleanup();
  chamadas.length = 0;
});

async function abrir() {
  const { MimoMercadoPage } = await import("./mimo-mercado-page");
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MimoMercadoPage />
    </QueryClientProvider>,
  );
}

it("mostra a estimativa sem as barrinhas por padrão e avisa que não é auditoria", async () => {
  await abrir();
  expect(await screen.findByText("6 t")).toBeTruthy();
  expect(screen.getByText(/Estimativa, não venda auditada/)).toBeTruthy();
  expect(chamadas[0].categorias).not.toContain("barrinhas");
  expect(screen.getByText("Informe o preço por kg")).toBeTruthy();
});

it("calcula valor em reais quando o preço por kg é informado", async () => {
  await abrir();
  fireEvent.change(screen.getByPlaceholderText("R$ por kg"), { target: { value: "10" } });
  expect((await screen.findAllByText(/R\$\s?60\.000/)).length).toBeGreaterThan(0);
});

it("pede ao menos uma categoria quando todas são desmarcadas", async () => {
  await abrir();
  for (const nome of [
    "Misturas de bolo",
    "Geleias de fruta",
    "Temperinhos",
    "Misturas de panqueca",
  ]) {
    fireEvent.click(screen.getByRole("button", { name: nome }));
  }
  expect(screen.getByText("Escolha pelo menos uma categoria.")).toBeTruthy();
});

it("avisa preço inválido sem mandar ao servidor", async () => {
  await abrir();
  await screen.findByText("6 t");
  fireEvent.change(screen.getByPlaceholderText("R$ por kg"), { target: { value: "abc" } });
  expect(await screen.findByText("Use um valor como 12,50")).toBeTruthy();
  expect(chamadas.every((filtro) => filtro.precoKg === null)).toBe(true);
});

it("lista sozinho os produtos ativos do cadastro e aplica categoria e preço do escolhido", async () => {
  await abrir();
  expect(await screen.findByRole("button", { name: "Macarrão de letrinhas" })).toBeTruthy();
  expect(screen.getByText("Novidade secreta")).toBeTruthy();
  expect(screen.queryByText("Bolo antigo")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Geleia de uva 390 g" }));
  expect((await screen.findAllByText(/R\$\s?100\.000/)).length).toBeGreaterThan(0);
  expect(chamadas.at(-1)).toMatchObject({ categorias: ["geleias"], precoKg: 100 });
});

async function pesquisar(produto: string) {
  estudarNovo.mockResolvedValue({
    fontes: [{ titulo: "Giro News", url: "https://gironews.com/x" }],
    linhas: [
      { tipo: "item", partes: [{ texto: "Cresceu 5,7%", fontes: [1] }], semFonte: false },
      { tipo: "item", partes: [{ texto: "Vende 10%", fontes: [] }], semFonte: true },
    ],
  });
  await abrir();
  fireEvent.change(screen.getByLabelText("Produto para pesquisar"), { target: { value: produto } });
  fireEvent.click(screen.getByRole("button", { name: "Pesquisar" }));
}

it("pesquisa um produto fora do portfólio e mostra preços, lojas e link", async () => {
  const base = { nota: 4.5, avaliacoes: 120, foto: null };
  buscarNovo.mockResolvedValueOnce([
    { ...base, nome: "Pasta A 1 kg", preco: 20, loja: "Loja X", link: "https://x.com/a" },
    { ...base, nome: "Pasta B 500 g", preco: 40, loja: "Loja X", link: null },
  ]);
  await pesquisar(" pasta de amendoim ");
  const link = await screen.findByRole("link", { name: "Pasta A 1 kg" });
  expect(link.getAttribute("href")).toBe("https://x.com/a");
  expect(screen.getByText(/R\$\s?30,00/)).toBeTruthy();
  expect(screen.getByText(/Loja X \(2\)/)).toBeTruthy();
  expect(buscarNovo).toHaveBeenCalledWith({ data: { produto: "pasta de amendoim" } });
});

it("mostra o aviso quando a pesquisa falha ou não acha nada", async () => {
  buscarNovo.mockRejectedValueOnce(new Error("falta a chave da SerpApi"));
  await pesquisar("granola");
  expect(await screen.findByText(/falta a chave da SerpApi/)).toBeTruthy();
  // O estudo aparece mesmo com a busca de preços fora do ar.
  expect(await screen.findByText("Cresceu 5,7%")).toBeTruthy();
  expect(screen.getByLabelText("Fonte 1").getAttribute("href")).toBe("https://gironews.com/x");
  expect(screen.getAllByText("(número sem fonte ligada)")).toHaveLength(1);
  buscarNovo.mockResolvedValueOnce([]);
  fireEvent.click(screen.getByRole("button", { name: "Pesquisar" }));
  expect(await screen.findByText(/Nenhuma oferta encontrada/)).toBeTruthy();
});
