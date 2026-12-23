// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Criativo } from "@/lib/mimo-criativos-catalogo";

const api = vi.hoisted(() => ({ gerar: vi.fn(), usar: vi.fn() }));
vi.mock("@/lib/mimo-criativo-png", async (original) => ({
  ...(await original<typeof import("@/lib/mimo-criativo-png")>()),
  criativoParaPng: async () => new Blob(["png"]),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/mimo-criativos.functions", () => ({
  gerarCriativosMimo: api.gerar,
  usarCriativoMimo: api.usar,
}));
import { MimoCriativosPage } from "./mimo-criativos-page";

const arte: Criativo = {
  publico: "revenda",
  cena: "mascote",
  cor: "lousa",
  tag: "Lojistas",
  titulo: ["Volta", "às aulas"],
  subtitulo: "Leve a MiMo para a sua loja.",
  cta: "Quero revender",
  produtos: ["geleia-uva", "display-maca-mamao"],
  rotulos: [],
  mes: "",
  preco: null,
  anuncio: { titulo: "MiMo na loja", texto: "Sua loja está pronta?", mensagem: "Olá!" },
};
const comId = (...artes: Criativo[]) => artes.map((criativo, i) => ({ id: `arte-${i}`, criativo }));
const abrir = () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MimoCriativosPage />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("O que você quer anunciar?"), {
    target: { value: "volta às aulas" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Gerar criativos" }));
};

beforeEach(() => {
  api.gerar.mockReset();
});
afterEach(cleanup);

it("mostra cada opção em Feed e Stories", async () => {
  api.gerar.mockResolvedValue(comId(arte, { ...arte, titulo: ["Verão", "MiMo"] }));
  abrir();
  await screen.findByRole("article", { name: "Verão MiMo" });
  expect(screen.getAllByRole("img", { name: /^Feed 4:5|^Stories 9:16/ })).toHaveLength(4);
});

it("ajusta a arte escolhida sem mexer nas outras", async () => {
  api.gerar.mockResolvedValueOnce(comId(arte, { ...arte, titulo: ["Outra", "ideia"] }));
  abrir();
  const cartao = within(await screen.findByRole("article", { name: "Volta às aulas" }));
  api.gerar.mockResolvedValueOnce([
    { id: "ajustada", criativo: { ...arte, titulo: ["Volta", "com tudo"] } },
  ]);
  fireEvent.change(cartao.getByLabelText("O que mudar nesta arte"), {
    target: { value: "outro título" },
  });
  fireEvent.click(cartao.getByRole("button", { name: "Ajustar" }));
  expect(await screen.findByRole("article", { name: "Volta com tudo" })).toBeTruthy();
  expect(api.gerar.mock.calls[1][0]).toEqual({ data: { pedido: "outro título", base: arte } });
  expect(screen.getByRole("article", { name: "Outra ideia" })).toBeTruthy();
});

it("baixar ensina o gerador, e a falha disso não atrapalha", async () => {
  api.gerar.mockResolvedValue(comId(arte));
  api.usar.mockRejectedValue(new Error("sem rede"));
  abrir();
  fireEvent.click(await screen.findByRole("button", { name: "Feed 4:5" }));
  await waitFor(() => expect(api.usar).toHaveBeenCalledWith({ data: { id: "arte-0" } }));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("mostra o erro quando a geração falha", async () => {
  api.gerar.mockRejectedValue(new Error("A IA não respondeu agora."));
  abrir();
  expect((await screen.findByRole("alert")).textContent).toContain("A IA não respondeu agora.");
});
