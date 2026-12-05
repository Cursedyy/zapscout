// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { documentoDreVazio, documentoDreSchema } from "@/lib/mimo-televendas-dre";
import { MimoTelevendasEditor } from "./mimo-televendas-editor";
import { MimoTelevendasOperacional } from "./mimo-televendas-operacional";
afterEach(cleanup);
function Editor() {
  const [d, setD] = useState(documentoDreVazio("2001-02-01"));
  return (
    <>
      <MimoTelevendasEditor documento={d} alterar={setD} />
      <output data-testid="estado">
        {documentoDreSchema.safeParse(d).success ? JSON.stringify(d) : "inválido"}
      </output>
    </>
  );
}
it("edita reais e percentuais separadamente sem preencher valores ausentes", () => {
  render(<Editor />);
  fireEvent.change(screen.getByLabelText("Receita bruta (R$)"), { target: { value: "123,45" } });
  let d = JSON.parse(screen.getByTestId("estado").textContent!);
  expect(d.realizado.valores.receitaBruta).toBe("123.45");
  expect(d.orcado.valores).toEqual({});
  fireEvent.click(screen.getByRole("button", { name: "Orçado" }));
  fireEvent.change(screen.getByLabelText("Margem antes das deduções (%)"), {
    target: { value: "12,5" },
  });
  d = JSON.parse(screen.getByTestId("estado").textContent!);
  expect(d.orcado.margemAntesDeducoes).toBe("0.125");
  fireEvent.change(screen.getByLabelText("Margem antes das deduções (%)"), {
    target: { value: "-1" },
  });
  expect(screen.getByTestId("estado").textContent).toBe("inválido");
  fireEvent.click(screen.getByRole("button", { name: /Realizado/ }));
  fireEvent.click(screen.getByRole("button", { name: "Orçado" }));
  expect(screen.getByTestId("estado").textContent).toBe("inválido");
});
it("consulta indisponível e meta inválida ficam explícitas sem quebrar a tela", () => {
  render(
    <MimoTelevendasOperacional
      competencia="2001-02-01"
      operacional={null}
      metas={{
        "mes:2001-02-01": {
          faturamento: "inválido",
          clientes: null,
          capturados: null,
          qualificados: null,
          convertidos: null,
        },
      }}
    />,
  );
  expect(screen.getByText(/Ausência de consulta/)).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("metas inválidas");
});
