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
    HTMLElement.prototype.setPointerCapture = vi.fn();
    Object.defineProperty(window, "innerWidth", { value: 1200, writable: true });
    Object.defineProperty(window, "innerHeight", { value: 800, writable: true });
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

    const mascote = screen.getByRole("button", { name: "Abrir conversa com o Mimus" });
    await waitFor(() => expect(mascote.dataset.reducedMotion).toBe("true"));
    await userEvent.click(mascote);
    await userEvent.type(screen.getByLabelText("Pergunte ao Mimus"), "Ajuda");
    await userEvent.click(screen.getByRole("button", { name: "Enviar pergunta" }));
    await screen.findByText("Resposta.");

    expect(window.matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    expect(Element.prototype.scrollIntoView).toHaveBeenLastCalledWith({
      behavior: "auto",
      block: "nearest",
    });
  });

  it("arrasta, encaixa na borda e não abre o chat por acidente", () => {
    render(<MimusChat rota="/mimo" />);
    const mascote = screen.getByRole("button", { name: "Abrir conversa com o Mimus" });

    fireEvent.pointerDown(mascote, { pointerId: 1, button: 0, clientX: 1100, clientY: 350 });
    fireEvent.pointerMove(mascote, { pointerId: 1, clientX: 720, clientY: 420 });
    fireEvent.pointerUp(mascote, { pointerId: 1, clientX: 720, clientY: 420 });
    fireEvent.click(mascote);

    expect(screen.queryByLabelText("Pergunte ao Mimus")).toBeNull();
    expect(mascote.style.transform).toMatch(/translate3d\(1144px,|, (-16|744)px,/);
  });

  it("aceita arraste por toque sem confundir com toque curto", () => {
    render(<MimusChat rota="/mimo" />);
    const mascote = screen.getByRole("button", { name: "Abrir conversa com o Mimus" });

    fireEvent.pointerDown(mascote, {
      pointerId: 2,
      pointerType: "touch",
      button: 0,
      clientX: 1100,
      clientY: 350,
    });
    fireEvent.pointerMove(mascote, {
      pointerId: 2,
      pointerType: "touch",
      clientX: 900,
      clientY: 160,
    });
    fireEvent.pointerUp(mascote, {
      pointerId: 2,
      pointerType: "touch",
      clientX: 900,
      clientY: 160,
    });
    fireEvent.click(mascote);

    expect(screen.queryByLabelText("Pergunte ao Mimus")).toBeNull();
  });

  it("pausa o passeio com hover, chat aberto e aba oculta", () => {
    vi.useFakeTimers();
    const { unmount } = render(<MimusChat rota="/mimo" />);
    vi.advanceTimersByTime(16);
    const mascote = screen.getByRole("button", { name: "Abrir conversa com o Mimus" });
    const inicial = mascote.style.transform;

    fireEvent.pointerEnter(mascote);
    const interagindo = mascote.style.transform;
    expect(interagindo).not.toBe(inicial);
    vi.advanceTimersByTime(16_000);
    expect(mascote.style.transform).toBe(interagindo);
    fireEvent.pointerLeave(mascote);
    const antesDoChat = mascote.style.transform;
    fireEvent.click(mascote);
    vi.advanceTimersByTime(16_000);
    expect(mascote.style.transform).toBe(antesDoChat);
    fireEvent.keyDown(document, { key: "Escape" });
    const antesDeOcultar = mascote.style.transform;
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(16_000);
    expect(mascote.style.transform).toBe(antesDeOcultar);

    unmount();
    vi.useRealTimers();
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
  });
});
