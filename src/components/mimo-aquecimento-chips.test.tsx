// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({ painel: vi.fn(), configurar: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/mimo-aquecimento.functions", () => ({
  painelAquecimentoMimo: api.painel,
  configurarAquecimentoMimo: api.configurar,
}));
import { MimoAquecimentoChips } from "./mimo-aquecimento-chips";

const chip = (id: string, numero: string, ativo = true) => ({
  id,
  instancia_id: `i-${id}`,
  numero_comercial: numero,
  finalidade: "entrada",
  ativo,
  confirmado_em: `2026-12-11T1${id === "a" ? 0 : 1}:00:00Z`,
});
const CHIPS = [chip("a", "555381003562"), chip("b", "555381004693")];
const painel = (extra = {}) => ({
  disponivel: true,
  ativo: false,
  ate: null,
  hoje: "2026-12-11",
  enviadasHoje: {},
  falhasHoje: 0,
  ultimas: [],
  ...extra,
});
let client: QueryClient;
beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  client.clear();
});
const montar = (administrador = true, chips = CHIPS) =>
  render(
    <QueryClientProvider client={client}>
      <MimoAquecimentoChips administrador={administrador} chips={chips} />
    </QueryClientProvider>,
  );

it("liga o aquecimento por 7 dias por padrão", async () => {
  api.painel.mockResolvedValue(painel());
  api.configurar.mockResolvedValue({ ativo: true, ate: "2026-12-18" });
  montar();
  expect(await screen.findByText("Desligado")).toBeTruthy();
  expect((screen.getByLabelText("Aquecer até") as HTMLInputElement).value).toBe("2026-12-18");
  await userEvent.click(screen.getByRole("button", { name: "Ligar aquecimento" }));
  expect(api.configurar).toHaveBeenCalledWith({ data: { ativo: true, ate: "2026-12-18" } });
});

it("mostra o que cada chip enviou hoje, as últimas mensagens e permite desligar", async () => {
  api.painel.mockResolvedValue(
    painel({
      ativo: true,
      ate: "2026-12-16",
      enviadasHoje: { a: 4, b: 3 },
      falhasHoje: 1,
      ultimas: [
        {
          id: "m1",
          de_vinculo: "b",
          para_vinculo: "a",
          texto: "Tudo certo!",
          estado: "enviada",
          motivo: "",
          quando: "2026-12-11T13:05:00Z",
        },
        {
          id: "m2",
          de_vinculo: "a",
          para_vinculo: "b",
          texto: "Bom dia!",
          estado: "falha",
          motivo: "desconectado",
          quando: "2026-12-11T12:50:00Z",
        },
      ],
    }),
  );
  api.configurar.mockResolvedValue({ ativo: false, ate: "2026-12-16" });
  montar();
  expect(await screen.findByText("Ligado até 16/12")).toBeTruthy();
  expect(screen.getByText(/Chip 1 enviou 4 · Chip 2 enviou 3 · 1 sem envio/)).toBeTruthy();
  expect(screen.getByText(/10:05/).closest("li")?.textContent).toContain(
    "Chip 2 → Chip 1: “Tudo certo!”",
  );
  expect(screen.getByText(/não saiu: desconectado/)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Desligar" }));
  expect(api.configurar).toHaveBeenCalledWith({ data: { ativo: false, ate: "2026-12-16" } });
});

it("com um chip ativo só, ou para o gestor, não há botão de ligar", async () => {
  api.painel.mockResolvedValue(painel());
  montar(true, [CHIPS[0], { ...CHIPS[1], ativo: false }]);
  expect(await screen.findByText(/pelo menos 2 chips/)).toBeTruthy();
  cleanup();
  montar(false);
  await screen.findByText("Desligado");
  expect(screen.queryByRole("button")).toBeNull();
});

it("erro ao salvar aparece na tela", async () => {
  api.painel.mockResolvedValue(painel());
  api.configurar.mockRejectedValue(
    new Error("Conecte pelo menos 2 números de disparo para ligar o aquecimento."),
  );
  montar();
  await userEvent.click(await screen.findByRole("button", { name: "Ligar aquecimento" }));
  expect((await screen.findByRole("alert")).textContent).toMatch("Conecte pelo menos 2");
});
