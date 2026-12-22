// @vitest-environment happy-dom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MimoFeedbackButton } from "./mimo-feedback-button";
import { MimoFeedbacksPage } from "./mimo-feedbacks-page";

const mocks = vi.hoisted(() => ({ listar: vi.fn(), enviar: vi.fn(), alterar: vi.fn(), preparar: vi.fn(), subir: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ uploadToSignedUrl: mocks.subir }) } },
}));
vi.mock("@/lib/mimo-feedback.functions", () => ({
  listarFeedbacksMimo: mocks.listar,
  enviarFeedbackMimo: mocks.enviar,
  alterarFeedbackMimo: mocks.alterar,
  prepararAnexoFeedbackMimo: mocks.preparar,
  baixarAnexoFeedbackMimo: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, onClick }: { to: string; children: ReactNode; onClick: () => void }) => (
    <a href={to} onClick={onClick}>{children}</a>
  ),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

const id = "12345678-1234-4234-8234-123456789abc";
const sugestao = {
  id, titulo: "Melhorar busca", mensagem: "Encontrar clientes pelo nome.",
  created_at: "2026-11-19T12:00:00+00:00", versao: 1, estado: "recebido",
};

function noPainel(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

it("envia pelo pop-up e permite acessar o painel de feedbacks", async () => {
  mocks.enviar.mockResolvedValue({ id });
  noPainel(<MimoFeedbackButton />);
  fireEvent.click(screen.getByRole("button", { name: "Dar feedback" }));
  expect(await screen.findByRole("dialog", { name: "Sugira uma melhoria" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Ver feedbacks" }).getAttribute("href")).toBe("/mimo/feedbacks");
  fireEvent.change(screen.getByLabelText("Título"), { target: { value: "  Melhorar busca " } });
  fireEvent.change(screen.getByLabelText("O que podemos melhorar?"), { target: { value: " Encontrar clientes pelo nome. " } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar sugestão" }));
  await waitFor(() => expect(mocks.enviar).toHaveBeenCalledWith({
    data: { id: expect.any(String), titulo: sugestao.titulo, mensagem: sugestao.mensagem },
  }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("vai para o menu em Leads com o mesmo nome, sem perder o texto digitado", async () => {
  const vaga = document.body.appendChild(document.createElement("div"));
  const client = new QueryClient();
  const tela = (props: { vaga?: HTMLElement; soIcone?: boolean }) => (
    <QueryClientProvider client={client}><MimoFeedbackButton {...props} /></QueryClientProvider>
  );
  const { rerender } = render(tela({}));
  fireEvent.click(screen.getByRole("button", { name: "Dar feedback" }));
  fireEvent.change(await screen.findByLabelText("Título"), { target: { value: "Rascunho" } });
  rerender(tela({ vaga, soIcone: true }));
  expect(vaga.contains(screen.getByRole("button", { name: "Dar feedback" }))).toBe(true);
  expect(screen.getByLabelText<HTMLInputElement>("Título").value).toBe("Rascunho");
  cleanup();
  vaga.remove();
});

it("envia um arquivo de qualquer tipo junto da sugestão", async () => {
  mocks.enviar.mockResolvedValue({ id });
  mocks.preparar.mockResolvedValue({ caminho: "c", token: "t" });
  mocks.subir.mockResolvedValue({ error: null });
  noPainel(<MimoFeedbackButton />);
  fireEvent.click(screen.getByRole("button", { name: "Dar feedback" }));
  fireEvent.change(await screen.findByLabelText("Título"), { target: { value: "Erro" } });
  fireEvent.change(screen.getByLabelText("O que podemos melhorar?"), { target: { value: "Veja" } });
  const arquivo = new File(["x"], "planilha.xyz");
  fireEvent.change(screen.getByLabelText("Anexos (opcional)"), { target: { files: [arquivo] } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar sugestão" }));
  await waitFor(() => expect(mocks.subir).toHaveBeenCalledWith("c", "t", arquivo));
  expect(mocks.preparar).toHaveBeenCalledWith({
    data: { feedbackId: id, posicao: 0, nome: "planilha.xyz" },
  });
});

it.each([false, true])("exibe a sugestão e limita o seletor de status à administração (%s)", async (podeGerenciar) => {
  mocks.listar.mockResolvedValue({ feedbacks: [sugestao], proximo: null, podeGerenciar });
  mocks.alterar.mockResolvedValue({ id });
  noPainel(<MimoFeedbacksPage />);
  expect(await screen.findByText(sugestao.titulo)).toBeTruthy();
  expect(screen.getByText(sugestao.mensagem)).toBeTruthy();
  const seletor = screen.queryByRole("combobox", { name: `Status de ${sugestao.titulo}` });
  if (podeGerenciar && seletor) {
    fireEvent.change(seletor, { target: { value: "concluido" } });
    await waitFor(() => expect(mocks.alterar).toHaveBeenCalledWith({ data: { id, versao: 1, estado: "concluido" } }));
  } else {
    expect(podeGerenciar).toBe(false);
    expect(seletor).toBeNull();
    expect(screen.getByRole("button", { name: /Recebido/ }).textContent).toContain("1");
  }
});
