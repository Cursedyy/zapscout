// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MimoCampanhaDesenhosPage } from "./mimo-campanha-desenhos-page";

const f = vi.hoisted(() => ({ listar: vi.fn(), baixar: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-campanha-desenhos.functions", () => ({
  listarDesenhosMimo: f.listar,
  baixarDesenhoMimo: f.baixar,
}));

// Dados fictícios.
const envio = (id: string, instagram: string, mime: string) => ({
  id,
  instagram,
  mime,
  tamanho: 1024 * 1024,
  recebido_em: "2026-12-03T15:00:00Z",
});

function montar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MimoCampanhaDesenhosPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  const guardado = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (chave: string) => guardado.get(chave) ?? null,
    setItem: (chave: string, valor: string) => guardado.set(chave, valor),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("abre o desenho no painel pelo botão Ver, sem baixar", async () => {
  f.listar.mockResolvedValue({
    envios: [envio("10000000-0000-4000-8000-000000000001", "artista.teste", "image/png")],
    proximo: null,
  });
  f.baixar.mockResolvedValue("https://storage.exemplo/desenho.png?token=x");
  montar();

  fireEvent.click(await screen.findByRole("button", { name: "Ver envio de @artista.teste" }));

  const imagem = await screen.findByRole("img", { name: "Desenho enviado por @artista.teste" });
  expect(imagem.getAttribute("src")).toBe("https://storage.exemplo/desenho.png?token=x");
  expect(f.baixar).toHaveBeenCalledWith({
    data: { id: "10000000-0000-4000-8000-000000000001", modo: "ver" },
  });
});

it("mostra vídeo antigo com player e avisa quando o arquivo não abre", async () => {
  f.listar.mockResolvedValue({
    envios: [
      envio("10000000-0000-4000-8000-000000000002", "video.teste", "video/mp4"),
      envio("10000000-0000-4000-8000-000000000003", "falha.teste", "image/jpeg"),
    ],
    proximo: null,
  });
  f.baixar
    .mockResolvedValueOnce("https://storage.exemplo/video.mp4?token=y")
    .mockRejectedValueOnce(new Error("falhou"));
  montar();

  fireEvent.click(await screen.findByRole("button", { name: "Ver envio de @video.teste" }));
  const dialogo = await screen.findByRole("dialog");
  await vi.waitFor(() =>
    expect(dialogo.querySelector("video")?.getAttribute("src")).toBe(
      "https://storage.exemplo/video.mp4?token=y",
    ),
  );
  fireEvent.keyDown(dialogo, { key: "Escape" });

  fireEvent.click(await screen.findByRole("button", { name: "Ver envio de @falha.teste" }));
  expect(
    await screen.findByText("Não foi possível abrir o arquivo. Tente novamente."),
  ).toBeTruthy();
});

it("marca e desmarca o envio como visto e lembra depois de recarregar", async () => {
  f.listar.mockResolvedValue({
    envios: [
      envio("10000000-0000-4000-8000-000000000004", "visto.teste", "image/png"),
      envio("10000000-0000-4000-8000-000000000005", "outro.teste", "image/png"),
    ],
    proximo: null,
  });
  montar();

  fireEvent.click(
    await screen.findByRole("button", { name: "Marcar envio de @visto.teste como visto" }),
  );
  expect(await screen.findByText("1 de 2 vistos")).toBeTruthy();
  expect(
    screen
      .getByRole("button", { name: "Desmarcar envio de @visto.teste como visto" })
      .getAttribute("aria-pressed"),
  ).toBe("true");

  cleanup();
  montar();
  expect(
    await screen.findByRole("button", { name: "Desmarcar envio de @visto.teste como visto" }),
  ).toBeTruthy();

  fireEvent.click(
    screen.getByRole("button", { name: "Desmarcar envio de @visto.teste como visto" }),
  );
  expect(await screen.findByText("0 de 2 vistos")).toBeTruthy();
});
