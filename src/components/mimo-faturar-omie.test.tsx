// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MimoFaturarOmie } from "./mimo-faturar-omie";
import type { LinhaFaturar } from "@/lib/mimo-faturar-omie";

const f = vi.hoisted(() => ({ conferir: vi.fn(), alterar: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-faturar-omie.functions", () => ({ conferirFaturamentoOmieMimo: f.conferir }));
vi.mock("@/lib/mimo-pedido.functions", () => ({ alterarStatusPedidoMimo: f.alterar }));

const linha = (p: Partial<LinhaFaturar> & { id: string; numero: number }): LinhaFaturar => ({
  pedido: {
    id: p.id,
    numero: p.numero,
    versao: 3,
    cliente: `Cliente ${p.numero}`,
    documento: "11222333000181",
    total: 100_000,
    produtos: 100_000,
    bloqueio: null,
    ...p.pedido,
  },
  candidatas: p.candidatas ?? [],
  sugerida: p.sugerida ?? null,
  situacao: p.situacao ?? "sem_nota",
});
const nf = (id: number, emissao: string, valor = 100_000) => ({
  id,
  numero: `1-${id}`,
  emissao,
  documento: "11222333000181",
  valor,
  diferenca: valor - 100_000,
  confere: valor === 100_000,
});

const resposta = {
  disponivel: true as const,
  periodo: { de: "2026-10-02", ate: "2026-11-30" },
  notasLidas: 3,
  notasSemDocumento: 0,
  pedidosIgnorados: 0,
  geradoEm: "2026-11-30T12:00:00Z",
  linhas: [
    linha({
      id: "p1",
      numero: 10,
      situacao: "pronto",
      sugerida: 1,
      candidatas: [nf(1, "2026-11-10")],
    }),
    linha({
      id: "p2",
      numero: 11,
      situacao: "escolher",
      candidatas: [nf(2, "2026-11-12"), nf(3, "2026-11-14", 90_000)],
    }),
    linha({
      id: "p3",
      numero: 12,
      situacao: "bloqueado",
      pedido: { bloqueio: "Confirme o recebimento PIX antes de faturar ou enviar." } as never,
    }),
  ],
};

beforeEach(() => {
  f.conferir.mockReset().mockResolvedValue(resposta);
  f.alterar.mockReset().mockResolvedValue({ salvo: true });
});
afterEach(cleanup);

function montar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MimoFaturarOmie />
    </QueryClientProvider>,
  );
}

it("só consulta o Omie quando a pessoa pede e já marca a NF encontrada", async () => {
  montar();
  expect(f.conferir).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: /Buscar NFs no Omie/ }));
  await screen.findByRole("table", { name: "Pedidos confirmados e NFs do Omie" });
  expect(f.conferir).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("NF do pedido 10")).toHaveProperty("value", "1");
  expect(screen.getByLabelText("NF do pedido 11")).toHaveProperty("value", "");
  expect(screen.queryByLabelText("NF do pedido 12")).toBeNull();
  expect(screen.getByText(/Confirme o recebimento PIX/)).toBeTruthy();
  expect(screen.getByRole("button", { name: /Faturar 1 pedido/ })).toBeTruthy();
});

it("fatura só depois de confirmar, com a data de emissão da NF escolhida", async () => {
  montar();
  await userEvent.click(screen.getByRole("button", { name: /Buscar NFs no Omie/ }));
  await screen.findByRole("table");
  await userEvent.selectOptions(screen.getByLabelText("NF do pedido 11"), "3");
  await userEvent.click(screen.getByRole("button", { name: /Faturar 2 pedido/ }));
  expect(f.alterar).not.toHaveBeenCalled();
  const dialogo = await screen.findByRole("dialog");
  await userEvent.click(within(dialogo).getByRole("button", { name: "Faturar" }));
  await waitFor(() => expect(f.alterar).toHaveBeenCalledTimes(2));
  expect(f.alterar.mock.calls.map((c) => c[0].data)).toEqual([
    { id: "p1", versao: 3, status: "faturado", motivo: null, faturadoEm: "2026-11-10" },
    { id: "p2", versao: 3, status: "faturado", motivo: null, faturadoEm: "2026-11-14" },
  ]);
  await screen.findByText(/Pedido #10: Faturado com a NF 1-1 de 10\/11\/2026/);
});

it("não deixa a mesma NF em dois pedidos", async () => {
  montar();
  await userEvent.click(screen.getByRole("button", { name: /Buscar NFs no Omie/ }));
  await screen.findByRole("table");
  f.conferir.mockResolvedValue(resposta);
  const p2 = screen.getByLabelText("NF do pedido 11");
  // Força a mesma NF do pedido 10 (opção sintética para o teste).
  const opcao = document.createElement("option");
  opcao.value = "1";
  opcao.textContent = "NF repetida";
  p2.appendChild(opcao);
  await userEvent.selectOptions(p2, "1");
  expect(await screen.findByText("A mesma NF foi escolhida para mais de um pedido.")).toBeTruthy();
  expect(screen.getByRole("button", { name: /Faturar 2 pedido/ })).toHaveProperty("disabled", true);
});

it("mostra falha de um pedido sem esconder os que deram certo", async () => {
  f.alterar
    .mockResolvedValueOnce({ salvo: true })
    .mockRejectedValueOnce(
      new Error("Pedido indisponível ou alterado. Reabra antes de continuar."),
    );
  montar();
  await userEvent.click(screen.getByRole("button", { name: /Buscar NFs no Omie/ }));
  await screen.findByRole("table");
  await userEvent.selectOptions(screen.getByLabelText("NF do pedido 11"), "2");
  await userEvent.click(screen.getByRole("button", { name: /Faturar 2 pedido/ }));
  await userEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", { name: "Faturar" }),
  );
  await screen.findByText(/Pedido #11: Pedido indisponível ou alterado/);
  expect(screen.getByText(/Pedido #10: Faturado/)).toBeTruthy();
});

it("avisa quando o Omie não está configurado", async () => {
  f.conferir.mockResolvedValue({ disponivel: false, mensagem: "Integração Omie indisponível." });
  montar();
  await userEvent.click(screen.getByRole("button", { name: /Buscar NFs no Omie/ }));
  expect(await screen.findByText("Integração Omie indisponível.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});
