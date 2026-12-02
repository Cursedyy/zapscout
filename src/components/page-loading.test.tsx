// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PageLoading } from "./page-loading";

const estado = vi.hoisted(() => ({ tema: true, caminho: "/mimo" }));

vi.mock("@tanstack/react-router", () => ({
  useRouterState: ({ select }: { select: (value: unknown) => unknown }) =>
    select({ location: { pathname: estado.caminho }, isLoading: true, status: "pending" }),
}));
vi.mock("@/lib/mimo-tema", () => ({
  FONTE_MARCA_URL: "",
  get MIMO_TEMA_MARCA() {
    return estado.tema;
  },
  get TEMA_MIMO() {
    return estado.tema ? "mimo-marca" : undefined;
  },
}));

afterEach(cleanup);

async function abrir(caminho: string, tema: boolean) {
  estado.caminho = caminho;
  estado.tema = tema;
  await act(async () => {
    render(<PageLoading />);
  });
}

it.each(["/mimo", "/mimo/leads"])("mostra a marca MiMo ao carregar %s", async (caminho) => {
  await abrir(caminho, true);
  expect(screen.getByAltText("MiMo. Esse Pode!").getAttribute("src")).toBe("/mimo/logo-marca.png");
  expect(screen.getByRole("status").getAttribute("data-theme")).toBe("mimo-marca");
  expect(screen.queryByText("ZapScout")).toBeNull();
});

it("volta ao carregamento ZapScout em /mimo com a chave desligada", async () => {
  await abrir("/mimo", false);
  expect(screen.getByText("ZapScout")).toBeTruthy();
  expect(screen.queryByAltText("MiMo. Esse Pode!")).toBeNull();
});

it.each(["/app", "/mimosa"])("mantém o carregamento ZapScout em %s", async (caminho) => {
  await abrir(caminho, true);
  expect(screen.getByText("ZapScout")).toBeTruthy();
  expect(screen.queryByAltText("MiMo. Esse Pode!")).toBeNull();
});
