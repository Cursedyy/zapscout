// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { MimoSkuClientesLista, ordenarSkuClientes } from "./mimo-sku-clientes-lista";

const catalogo = [
  { sku: "A1", produto: "Barra banana" },
  { sku: "B2", produto: "Mistura cacau" },
  { sku: "C3", produto: "Farinha de arroz" },
  { sku: "D4", produto: "Goma xantana" },
];
const linha = (clienteId: number, cliente: string, comprados: string[]) => ({
  clienteId,
  cliente,
  comprados: comprados.length,
  totalCatalogo: catalogo.length,
  naoCompra: catalogo.filter((p) => !comprados.includes(p.sku)),
});
const linhas = [
  linha(1, "Empório Grãos", ["A1"]),
  linha(2, "Casa Nutra", ["A1", "B2", "C3"]),
  linha(3, "Ánfora Mercado", ["A1", "B2", "C3", "D4"]),
];

afterEach(cleanup);

it("ordena por SKUs comprados e filtra sem acento", () => {
  expect(ordenarSkuClientes(linhas, "", "mais").map((l) => l.clienteId)).toEqual([3, 2, 1]);
  expect(ordenarSkuClientes(linhas, "", "menos").map((l) => l.clienteId)).toEqual([1, 2, 3]);
  expect(ordenarSkuClientes(linhas, "graos", "mais").map((l) => l.clienteId)).toEqual([1]);
  expect(ordenarSkuClientes(linhas, "ANFORA", "mais").map((l) => l.clienteId)).toEqual([3]);
});

it("mostra resumo e cobertura e esconde a lista de SKUs até abrir o cliente", async () => {
  const onCsv = vi.fn();
  render(<MimoSkuClientesLista catalogo={4} linhas={linhas} onCsv={onCsv} />);

  expect(screen.getByText("4 SKUs")).toBeTruthy();
  expect(screen.getByText("Compra o catálogo todo")).toBeTruthy();
  expect(screen.getByRole("meter", { name: /1 de 4 SKUs/ })).toBeTruthy();

  const graos = screen.getByText("Empório Grãos").closest("details")!;
  expect(graos.open).toBe(false);
  expect(within(graos).getByText("3 SKUs a oferecer")).toBeTruthy();
  await userEvent.click(within(graos).getByText("Empório Grãos"));
  expect(graos.open).toBe(true);
  expect(within(graos).getByText("Goma xantana")).toBeTruthy();

  await userEvent.type(screen.getByLabelText("Buscar cliente"), "xyz");
  expect(screen.getByText("Nenhum cliente encontrado para “xyz”.")).toBeTruthy();

  await userEvent.click(screen.getByRole("button", { name: "CSV" }));
  expect(onCsv).toHaveBeenCalledOnce();
});
