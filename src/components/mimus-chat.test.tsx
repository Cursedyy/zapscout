// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MimusChat } from "./mimus-chat";

const perguntar = vi.fn();
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => perguntar }));
vi.mock("@/lib/mimus.functions", () => ({ perguntarMimus: vi.fn() }));

describe("MimusChat", () => {
  beforeEach(() => {
    perguntar.mockReset();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("abre, envia, mostra a resposta e fecha com Esc", async () => {
    perguntar.mockResolvedValue({ resposta: "Esta tela ajuda a entender o mercado." });
    const usuario = userEvent.setup();
    render(<MimusChat rota="/mimo/mercado" />);

    await usuario.click(screen.getByRole("button", { name: "Abrir conversa com o Mimus" }));
    expect(screen.getByText(/Seu guia nesta tela: Inteligência de mercado/)).toBeTruthy();
    await usuario.type(screen.getByLabelText("Pergunte ao Mimus"), "O que vejo aqui?");
    await usuario.click(screen.getByRole("button", { name: "Enviar pergunta" }));
    expect(await screen.findByText("Esta tela ajuda a entender o mercado.")).toBeTruthy();
    expect(perguntar).toHaveBeenCalled();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByLabelText("Pergunte ao Mimus")).toBeNull());
  });
});
