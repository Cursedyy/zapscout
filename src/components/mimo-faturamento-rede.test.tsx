// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({ mes: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/mimo-carteira.functions", () => ({
  listarUnidadesRedeMimo: async () => [
    {
      id: "1",
      nome: "BIO MUNDO",
      rede: "Bio Mundo",
      cnpj: "11222333000181",
      cidade: "Pelotas",
      uf: "RS",
    },
    { id: "2", nome: "FITLAND", rede: "Fitland", cnpj: "", cidade: "", uf: "" },
  ],
}));
vi.mock("@/lib/mimo-relatorios-omie.functions", () => ({ faturamentoCnpjMesOmie: api.mes }));
const { MimoFaturamentoRede } = await import("./mimo-faturamento-rede");
afterEach(() => cleanup());

it("lê mês a mês, retoma depois de falha e troca de rede", async () => {
  api.mes.mockImplementation(async ({ data }: { data: { mes: string } }) =>
    api.mes.mock.calls.length === 2
      ? { disponivel: false, mensagem: "Omie ocupado." }
      : {
          disponivel: true,
          resultado: {
            mes: data.mes,
            fechado: true,
            invalidas: 0,
            parciaisSemValor: [],
            vendas: [{ cnpj: "11222333000181", cliente: "X", notas: 1, centavos: 10000 }],
          },
        },
  );
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MimoFaturamentoRede pausaMs={0} />
    </QueryClientProvider>,
  );
  expect(api.mes).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Gerar relatório" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Omie ocupado.");
  await user.click(screen.getByRole("button", { name: "Gerar relatório" }));
  expect(await screen.findByRole("heading", { name: "Bio Mundo" })).toBeTruthy();
  // 1 lido + 1 falha + os 2 que faltavam: o primeiro mês não é lido de novo.
  expect(api.mes).toHaveBeenCalledTimes(4);
  expect(screen.getByText("1 de 1")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: /Fitland/ }));
  expect(screen.getByText(/1 loja\(s\) sem CNPJ/)).toBeTruthy();
});
