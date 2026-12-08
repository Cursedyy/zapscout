// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MimoMetaCaptacao } from "./mimo-meta-captacao";

const definir = vi.fn();
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-meta-ads.functions", () => ({
  captacaoMetaMimo: async () => ({
    faltaBanco: false,
    falhaMeta: false,
    campanhas: [
      { id: "1", nome: "Verão", situacao: "ativa", captar: true },
      { id: "2", nome: "Natal", situacao: "concluida", captar: true },
    ],
  }),
  definirCaptacaoMetaMimo: (v: unknown) => definir(v),
}));
afterEach(cleanup);

const abrir = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MimoMetaCaptacao />
    </QueryClientProvider>,
  );
const chave = () => screen.getByRole("switch", { name: "Captar dados da campanha Verão" });

it("separa ativas e inativas e muda a chave sem esperar o servidor", async () => {
  definir.mockReturnValue(new Promise(() => {}));
  abrir();
  await screen.findByRole("tab", { name: "Ativas (1)" });
  screen.getByRole("tab", { name: "Inativas (1)" });
  expect(screen.queryByText("Natal")).toBeNull();
  fireEvent.click(chave());
  await waitFor(() => expect(chave().getAttribute("aria-checked")).toBe("false"));
  expect(chave().hasAttribute("disabled")).toBe(false);
});

it("volta a chave e avisa quando a gravação falha", async () => {
  definir.mockRejectedValue(new Error("Não foi possível salvar."));
  abrir();
  await screen.findByRole("tab", { name: "Ativas (1)" });
  fireEvent.click(chave());
  await screen.findByText("Não foi possível salvar.");
  expect(chave().getAttribute("aria-checked")).toBe("true");
});
