// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  calcularDre,
  documentoDreVazio,
  montarHistoricoDre,
  TRIBUTOS_DRE,
  ENTRADAS_DRE,
  METAS_PERCENTUAIS_DRE,
} from "@/lib/mimo-televendas-dre";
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
  render(
    <MimoTelevendasDreVisoes
      dados={dados}
      historico={montarHistoricoDre([
        { documento: segundo, estado: "rascunho", versao: 2 },
        { documento: primeiro, estado: "rascunho", versao: 1 },
      ])}
    />,
  );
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

it("histórico conserva estimativas, pendências e versão de cada mês ao alternar a competência selecionada", async () => {
  const janeiro = documentoDreVazio("2001-01-01"),
    fevereiro = documentoDreVazio("2001-02-01"),
    marco = documentoDreVazio("2001-03-01");
  for (const d of [janeiro, fevereiro]) {
    for (const lado of [d.orcado, d.realizado]) {
      for (const k of ENTRADAS_DRE) lado.valores[k] = "0";
      for (const k of METAS_PERCENTUAIS_DRE) lado.metasPercentuais[k] = "0";
      lado.margemAntesDeducoes = "1";
      lado.clientes = 1;
      lado.valores.receitaBruta = "100";
      for (const t of TRIBUTOS_DRE) lado.tributos[t] = { taxa: null, apurado: "0" };
    }
  }
  janeiro.realizado.tributos.icms = { taxa: "0.1", apurado: null };
  janeiro.orcado.tributos.pis = { taxa: "0.02", apurado: null };
  // Use the same adapter as the route, including saved status and version metadata.
  const historico = montarHistoricoDre([
    { documento: janeiro, estado: "validado", versao: 4 },
    { documento: fevereiro, estado: "validado", versao: 2 },
    { documento: marco, estado: "rascunho", versao: 1 },
  ]);
  expect(historico[0]).toMatchObject({
    estado: "validado",
    versao: 4,
    origemTributos: { realizado: { icms: "estimado" } },
  });
  const { rerender } = render(
    <MimoTelevendasDreVisoes dados={calcularDre(fevereiro)} historico={historico} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Histórico mensal" }));
  const cabecalhos = () =>
    ["jan.", "fev.", "mar."].map((m) => screen.getByRole("columnheader", { name: new RegExp(m) }));
  const [jan, fev, mar] = cabecalhos();
  expect(jan.textContent).toContain("Validado pela gestão · versão 4");
  expect(jan.textContent).toContain("Tributos estimados por taxa: ICMS");
  expect(jan.textContent).toContain("Tributos estimados por taxa: PIS");
  expect(fev.textContent).not.toContain("estimados por taxa");
  expect(within(fev).getAllByText("Tributos apurados.")).toHaveLength(2);
  expect(mar.textContent).toContain("Rascunho não validado · versão 1");
  expect(mar.textContent).toContain("Tributos pendentes: ICMS");
  expect(mar.textContent).toContain("Preenchimento incompleto");
  expect(screen.getByText("R$ 10,00")).toBeTruthy();
  expect(screen.getByText(/Comparativo das linhas do resumo executivo/).textContent).toContain(
    "selecione a competência e abra DRE",
  );
  const sinalizacao = cabecalhos().map((c) => c.textContent);
  for (const selecionado of [calcularDre(janeiro), null, calcularDre(fevereiro)]) {
    rerender(<MimoTelevendasDreVisoes dados={selecionado} historico={historico} />);
    expect(cabecalhos().map((c) => c.textContent)).toEqual(sinalizacao);
  }
});
