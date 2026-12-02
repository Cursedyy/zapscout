// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { NotaLiquida } from "@/lib/mimo-relatorios-omie";
import {
  MimoNotasLiquidasLista,
  filtrarNotasLiquidas,
  somarNotas,
} from "./mimo-notas-liquidas-lista";

const nota = (
  id: number,
  nf: string,
  data: string,
  cliente: string,
  total: number,
  frete = 0,
  devolvido = 0,
): NotaLiquida => ({
  id,
  nf,
  data,
  clienteId: id,
  cliente,
  totalCentavos: total,
  freteCentavos: frete,
  descontoCentavos: 0,
  devolvidoCentavos: devolvido,
  liquidoCentavos: total - frete - devolvido,
  devolucaoParcial: devolvido > 0,
});
const linhas = [
  nota(1, "1-490", "2026-11-03", "Empório Grãos", 100000, 5000),
  nota(2, "1-555", "2026-11-20", "Casa Nutra", 50000),
  nota(3, "1-642", "2026-11-11", "Ánfora Mercado", 300000, 0, 20000),
];

afterEach(cleanup);

it("ordena e filtra por NF ou cliente sem acento", () => {
  expect(filtrarNotasLiquidas(linhas, "", "recentes").map((n) => n.id)).toEqual([2, 3, 1]);
  expect(filtrarNotasLiquidas(linhas, "", "antigas").map((n) => n.id)).toEqual([1, 3, 2]);
  expect(filtrarNotasLiquidas(linhas, "", "maior").map((n) => n.id)).toEqual([3, 1, 2]);
  expect(filtrarNotasLiquidas(linhas, "anfora", "recentes").map((n) => n.id)).toEqual([3]);
  expect(filtrarNotasLiquidas(linhas, "555", "recentes").map((n) => n.id)).toEqual([2]);
  expect(somarNotas(linhas).liquidoCentavos).toBe(425000);
});

it("mostra indicadores e recalcula o rodapé quando filtra", async () => {
  const onCsv = vi.fn();
  render(
    <MimoNotasLiquidasLista
      linhas={linhas}
      totais={somarNotas(linhas)}
      parciais={[nota(9, "1-700", "2026-11-25", "Parcial Ltda", 80000)]}
      limite="Limite do relatório."
      onCsv={onCsv}
    />,
  );
  const reais = (s: string) => s.replace(/\s/g, " ");
  expect(reais(screen.getByText("Líquido no período").nextSibling!.textContent!)).toBe(
    "R$ 4.250,00",
  );
  expect(screen.getByText("3 notas · 3 clientes")).toBeTruthy();
  expect(screen.getByText("1 nota com devolução parcial ficou fora do total")).toBeTruthy();

  const tabela = screen.getByRole("table");
  expect(within(tabela).getByText("Total (3 notas)")).toBeTruthy();
  await userEvent.type(screen.getByLabelText("Buscar"), "casa");
  expect(within(tabela).getByText("Total filtrado (1 nota)")).toBeTruthy();
  expect(within(tabela).queryByText("Empório Grãos")).toBeNull();

  await userEvent.click(screen.getByRole("button", { name: "CSV" }));
  expect(onCsv).toHaveBeenCalledOnce();
});
