// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { LinhaSeparacao } from "@/lib/mimo-relatorios-omie";
import { MimoSeparacaoLista } from "./mimo-separacao-lista";

const linha = (
  sku: string,
  codigo: string,
  produto: string,
  porPedido: [string, number][],
): LinhaSeparacao => ({
  sku,
  codigo,
  produto,
  quantidade: porPedido.reduce((s, [, q]) => s + q, 0),
  pedidos: porPedido.length,
  porPedido: porPedido.map(([pedido, quantidade]) => ({ pedido, quantidade })),
});
const linhas = [
  linha("1", "DP001", "BARRA MIMO BANANA E CACAU - DISPLAY", [
    ["1530", 10],
    ["1531", 3],
  ]),
  linha("2", "M001", "BARRA NUTRITIVA MIMO BANANA E CACAU - CX C/60 UN", [["1530", 2]]),
  linha("3", "UN004", "MISTURA MAGICA BOLO DE CHOCOLATE 300G - UNIDADE", [["1532", 24]]),
  linha("4", "", "GELEIA DE UVA SEM ADIÇÃO DE AÇUCAR 390G - UNIDADE", [["1532", 12]]),
  linha("5", "PRD00004", "SU Pouch 160x240x80", [["1533", 100]]),
];

afterEach(cleanup);

it("agrupa por família, soma por embalagem e mostra a quantidade de cada pedido", async () => {
  const onCsv = vi.fn();
  render(
    <MimoSeparacaoLista etapa="Separar Estoque" linhas={linhas} pedidosNaEtapa={4} onCsv={onCsv} />,
  );

  const valor = (rotulo: string) => screen.getByText(rotulo).nextSibling!.textContent;
  expect(valor("Pedidos para separar")).toBe("4");
  expect(valor("Displays")).toBe("13");
  expect(valor("Caixas fechadas")).toBe("2");
  expect(valor("Unidades avulsas")).toBe("136");

  expect(screen.getAllByRole("region").map((s) => s.getAttribute("aria-label"))).toEqual([
    "Barrinhas",
    "Misturas mágicas",
    "Geleias",
    "Outros itens",
  ]);
  // Sem código legível, cai no código interno do Omie.
  expect(within(screen.getByRole("region", { name: "Geleias" })).getByText("4")).toBeTruthy();

  const display = screen.getByText("BARRA MIMO BANANA E CACAU - DISPLAY").closest("details")!;
  expect(within(display).getByText("displays")).toBeTruthy();
  expect(within(display).getByText("em 2 pedidos")).toBeTruthy();
  await userEvent.click(within(display).getByText("BARRA MIMO BANANA E CACAU - DISPLAY"));
  expect(display.open).toBe(true);
  expect(within(display).getByText("1531")).toBeTruthy();

  await userEvent.type(screen.getByLabelText("Buscar produto"), "dp001");
  expect(screen.getAllByRole("region")).toHaveLength(1);
  await userEvent.clear(screen.getByLabelText("Buscar produto"));
  await userEvent.type(screen.getByLabelText("Buscar produto"), "xyz");
  expect(screen.getByText("Nenhum produto encontrado para “xyz”.")).toBeTruthy();

  await userEvent.click(screen.getByRole("button", { name: "CSV" }));
  expect(onCsv).toHaveBeenCalledOnce();
});
