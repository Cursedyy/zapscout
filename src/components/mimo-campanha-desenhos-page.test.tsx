// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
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

afterEach(() => {
  cleanup();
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
