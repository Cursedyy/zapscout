// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MimusChat } from "./mimus-chat";

const perguntar = vi.fn();
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => perguntar }));
vi.mock("@/lib/mimus.functions", () => ({ perguntarMimus: vi.fn() }));

describe("MimusChat", () => {
  afterEach(cleanup);
  beforeEach(() => {
    perguntar.mockReset();
    Element.prototype.scrollIntoView = vi.fn();
    window.matchMedia = vi.fn().mockReturnValue({ matches: false });
  });

  it("abre pelo teclado, move o foco, envia, mostra a resposta e fecha com Esc", async () => {
    perguntar.mockResolvedValue({ resposta: "Esta tela ajuda a entender o mercado." });
    const usuario = userEvent.setup();
    render(<MimusChat rota="/mimo/mercado" />);

    const gatilho = screen.getByRole("button", { name: "Abrir conversa com o Mimus" });
    gatilho.focus();
    await usuario.keyboard("{Enter}");
    expect(screen.getByText(/Seu guia nesta tela: Inteligência de mercado/)).toBeTruthy();
    const campo = screen.getByLabelText("Pergunte ao Mimus");
    await waitFor(() => expect(document.activeElement).toBe(campo));
    await usuario.type(campo, "O que vejo aqui?");
    await usuario.click(screen.getByRole("button", { name: "Enviar pergunta" }));
    expect(await screen.findByText("Esta tela ajuda a entender o mercado.")).toBeTruthy();
    expect(perguntar).toHaveBeenCalled();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByLabelText("Pergunte ao Mimus")).toBeNull());
    expect(document.activeElement).toBe(gatilho);
  });

  it("não usa rolagem suave quando reduzir movimento está ativo", async () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    perguntar.mockResolvedValue({ resposta: "Resposta." });
    render(<MimusChat rota="/mimo" />);

    await userEvent.click(screen.getByRole("button", { name: "Abrir conversa com o Mimus" }));
    await userEvent.type(screen.getByLabelText("Pergunte ao Mimus"), "Ajuda");
    await userEvent.click(screen.getByRole("button", { name: "Enviar pergunta" }));
    await screen.findByText("Resposta.");

    expect(window.matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    expect(Element.prototype.scrollIntoView).toHaveBeenLastCalledWith({
      behavior: "auto",
      block: "nearest",
    });
  });
});
