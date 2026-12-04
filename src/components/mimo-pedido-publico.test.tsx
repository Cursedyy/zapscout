// @vitest-environment happy-dom
// Servidor simulado: nenhum pedido real é enviado.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ carregar: vi.fn(), enviar: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/routes/mimo.pedido-publico", () => ({
  Route: { useSearch: () => ({ token: "t".repeat(64) }) },
}));
vi.mock("@/lib/mimo-pedido-publico.functions", () => ({
  carregarLinkPedidoMimo: s.carregar,
  enviarLinkPedidoMimo: s.enviar,
}));

import { PedidoPublicoMimo } from "./mimo-pedido-publico";

// Valores fictícios.
const dados = {
  leadNome: "Maria Souza",
  minimo: 150000,
  catalogo: [
    { codigo: "A1", nome: "Produto A", unidade: "Display", preco: 50000, categoria: "Barrinhas" },
    { codigo: "B1", nome: "Produto B", unidade: "Unidade", preco: 10000, categoria: "Bolos" },
  ],
  kits: [
    {
      id: "k1",
      nome: "Kit Inicial",
      itens: [
        { codigo: "A1", quantidade: 3 },
        { codigo: "B1", quantidade: 1 },
      ],
    },
  ],
};

const montar = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PedidoPublicoMimo />
    </QueryClientProvider>,
  );

let memoria = new Map<string, string>();
beforeEach(() => {
  memoria = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => memoria.get(k) ?? null,
    setItem: (k: string, v: string) => void memoria.set(k, v),
    removeItem: (k: string) => void memoria.delete(k),
  });
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("PedidoPublicoMimo", () => {
  it("só libera a revisão ao atingir o mínimo e envia as quantidades", async () => {
    const user = userEvent.setup();
    s.carregar.mockResolvedValue(dados);
    s.enviar.mockResolvedValue({ recebido: true, numero: 321 });
    montar();
    expect(await screen.findByText(/Olá, Maria!/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Adicionar Produto A" }));
    await user.click(screen.getByRole("button", { name: "Colocar mais um de Produto A" }));
    expect(screen.getByText(/Faltam R\$\s?500,00 para o mínimo/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /2 itens/ }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    await user.click(screen.getByRole("button", { name: "Colocar mais um de Produto A" }));
    await user.click(screen.getByRole("button", { name: /Revisar pedido/ }));
    expect(screen.getByRole("heading", { name: "Confira seu pedido" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Enviar pedido/ }));
    expect(s.enviar).toHaveBeenCalledWith({
      data: { token: "t".repeat(64), quantidades: { A1: 3 } },
    });
    expect(await screen.findByText("Pedido recebido!")).toBeTruthy();
    expect(screen.getByText("321")).toBeTruthy();
    expect(memoria.size).toBe(0);
  });

  it("aplica um kit pronto e guarda o rascunho no aparelho", async () => {
    const user = userEvent.setup();
    s.carregar.mockResolvedValue(dados);
    montar();
    const kit = await screen.findByRole("button", { name: /Kit Inicial/ });
    expect(within(kit).getByText(/1\.600,00/)).toBeTruthy();
    await user.click(kit);
    expect((screen.getByLabelText("Quantidade de Produto A") as HTMLInputElement).value).toBe("3");
    expect(screen.getByText("Pedido mínimo atingido ✓")).toBeTruthy();
    expect(JSON.parse([...memoria.values()][0] ?? "{}")).toEqual({ A1: 3, B1: 1 });
  });

  it("mostra o erro do envio sem perder o pedido", async () => {
    const user = userEvent.setup();
    s.carregar.mockResolvedValue(dados);
    s.enviar.mockRejectedValue(new Error("Este link expirou ou já foi utilizado."));
    montar();
    await user.click(await screen.findByRole("button", { name: /Kit Inicial/ }));
    await user.click(screen.getByRole("button", { name: /Revisar pedido/ }));
    await user.click(screen.getByRole("button", { name: /Enviar pedido/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("expirou");
    expect(screen.getByRole("heading", { name: "Confira seu pedido" })).toBeTruthy();
  });

  it("explica quando o link não vale mais", async () => {
    s.carregar.mockRejectedValue(new Error("x"));
    montar();
    expect(await screen.findByText("Este link não está mais ativo")).toBeTruthy();
  });
});
