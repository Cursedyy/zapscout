// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ consultar: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-whatsapp-parado.functions", () => ({ whatsappsParadosMimo: api.consultar }));
import { MimoWhatsappParado } from "./mimo-whatsapp-parado";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const montar = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MimoWhatsappParado />
    </QueryClientProvider>,
  );

it("diz de quem é o número, desde quando parou e como voltar", async () => {
  api.consultar.mockResolvedValue([
    {
      nome: "Fulano",
      final: "0000",
      conexao: "desconectado",
      situacao: "caiu",
      ultimaMensagem: "2026-12-05T01:00:00Z",
      confirmadoEm: "2026-11-23T15:00:00Z",
    },
  ]);
  montar();
  const texto = (await screen.findByRole("alert")).textContent;
  expect(texto).toContain("O WhatsApp de Fulano (final 0000) está desconectado.");
  expect(texto).toContain("Última mensagem registrada em 04/12.");
  expect(texto).toContain("QR Code");
});

it("não mostra nada quando todos registram", async () => {
  api.consultar.mockResolvedValue([]);
  const { container } = montar();
  await waitFor(() => expect(api.consultar).toHaveBeenCalled());
  expect(container.textContent).toBe("");
});
