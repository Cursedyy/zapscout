// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { calcularMercado, type FiltroMercado } from "@/lib/mimo-mercado";

const dados = {
  anoPof: 2018,
  anoPopulacao: 2026,
  kgPerCapita: {
    "104485": { "35": 0.5 },
    "4586": { "35": 0.1 },
    "4672": { "35": 0 },
    "104486": { "35": 0 },
    "4154": { "35": 3 },
  },
  municipios: [[3550308, "São Paulo", 10_000] as [number, string, number]],
};
const chamadas: FiltroMercado[] = [];
vi.mock("@tanstack/react-start", () => ({
  useServerFn:
    () =>
    async ({ data }: { data: FiltroMercado }) => {
      chamadas.push(data);
      return calcularMercado(dados, data);
    },
}));
vi.mock("@/lib/mimo-mercado.functions", () => ({ consultarMercadoMimo: {} }));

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
