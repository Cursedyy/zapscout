// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { calcularDre, documentoDreVazio } from "@/lib/mimo-televendas-dre";
import { MimoTelevendasDreVisoes } from "./mimo-televendas-dre-visoes";

afterEach(cleanup);
it("diferencia competência ausente de demonstrativo incompleto sem apresentar zero inventado", () => {
  const { rerender } = render(<MimoTelevendasDreVisoes dados={null} />);
  expect(screen.getByRole("status").textContent).toContain("Nenhum demonstrativo");
  rerender(<MimoTelevendasDreVisoes dados={calcularDre(documentoDreVazio("2031-02-01"))} />);
  expect(screen.getByRole("status").textContent).toContain("Preenchimento incompleto");
  expect(screen.queryByText("R$ 0,00")).toBeNull();
});
it("as três visões usam o mesmo cálculo e histórico ordenado sem consolidar competências ausentes", async () => {
  const primeiro = documentoDreVazio("2031-01-01"),
    segundo = documentoDreVazio("2031-02-01");
  primeiro.realizado.valores.receitaBruta = "123.45";
  segundo.realizado.valores.receitaBruta = "234.56";
  const dados = calcularDre(segundo);
  render(<MimoTelevendasDreVisoes dados={dados} historico={[dados, calcularDre(primeiro)]} />);
  expect(screen.getByText("R$ 234,56")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Resumo executivo" }));
  expect(screen.getByText("R$ 234,56")).toBeTruthy();
  expect(screen.queryByText("Salários e encargos fixos")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Histórico mensal" }));
  const table = screen.getByRole("table");
  expect(within(table).getByText("R$ 123,45")).toBeTruthy();
  expect(within(table).getByText("R$ 234,56")).toBeTruthy();
  expect(table.textContent!.indexOf("jan.")).toBeLessThan(table.textContent!.indexOf("fev."));
});
