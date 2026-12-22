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
    const guardado = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (chave: string) => guardado.get(chave) ?? null,
      setItem: (chave: string, valor: string) => guardado.set(chave, valor),
    });
    perguntar.mockReset();
    Element.prototype.scrollIntoView = vi.fn();
    window.matchMedia = vi.fn().mockReturnValue({ matches: false });
    globalThis.ResizeObserver = class {
      observe() {}
      disconnect() {}
      unobserve() {}
    };
    Object.defineProperty(window, "innerWidth", { value: 1200, writable: true });
    Object.defineProperty(window, "innerHeight", { value: 800, writable: true });
  });

  it("abre pelo teclado, envia, mostra a resposta e fecha com Esc", async () => {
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

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByLabelText("Pergunte ao Mimus")).toBeNull());
    expect(document.activeElement).toBe(gatilho);
  });

  it("corta respostas longas no histórico para a próxima pergunta não ser recusada", async () => {
    perguntar.mockResolvedValue({ resposta: "a".repeat(2500) });
    const usuario = userEvent.setup();
    render(<MimusChat rota="/mimo" />);
    await usuario.click(screen.getByRole("button", { name: "Abrir conversa com o Mimus" }));
    for (const texto of ["um", "dois"]) {
      await usuario.type(screen.getByLabelText("Pergunte ao Mimus"), `${texto}{Enter}`);
      await waitFor(() => expect(screen.queryByText("Mimus está pensando…")).toBeNull());
    }
    expect(perguntar).toHaveBeenCalledTimes(2);
    expect(perguntar.mock.calls[1][0].data.historico[1].content).toHaveLength(2000);
  });

  it("mantém posição fixa com hover, foco e cliques repetidos", async () => {
    render(<MimusChat rota="/mimo" />);
    const mascote = screen.getByRole("button", { name: "Abrir conversa com o Mimus" });
    const estilo = mascote.getAttribute("style");
    fireEvent.pointerEnter(mascote);
    mascote.focus();
    expect(mascote.getAttribute("style")).toBe(estilo);

    await userEvent.click(mascote);
    expect(screen.getByRole("button", { name: "Fechar conversa do Mimus" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Fechar conversa com o Mimus" }));
    expect(screen.queryByLabelText("Pergunte ao Mimus")).toBeNull();
    expect(mascote.getAttribute("style")).toBe(estilo);
  });

  it("arrasta sem abrir a conversa, guarda o lugar e não sai da tela", async () => {
    const { unmount } = render(<MimusChat rota="/mimo" />);
    const mascote = screen.getByRole("button", { name: "Abrir conversa com o Mimus" });
    fireEvent.pointerDown(mascote, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(mascote, { clientX: 310, clientY: 5000 });
    fireEvent.pointerUp(mascote);
    fireEvent.click(mascote);
    expect(screen.queryByLabelText("Pergunte ao Mimus")).toBeNull();
    const salva = { x: 300, y: 800 - 76 - 12 };
    expect(JSON.parse(localStorage.getItem("mimo:mimus-posicao")!)).toEqual(salva);

    unmount();
    render(<MimusChat rota="/mimo" />);
    const outro = screen.getByRole("button", { name: "Abrir conversa com o Mimus" });
    // O happy-dom não entende o max()/min() de left e top; right prova que a posição salva foi usada.
    await waitFor(() => expect(outro.style.right).toBe("auto"));

    // Tremida menor que o limiar continua sendo clique.
    fireEvent.pointerDown(outro, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(outro, { clientX: 12, clientY: 11 });
    fireEvent.pointerUp(outro);
    fireEvent.click(outro);
    expect(await screen.findByLabelText("Pergunte ao Mimus")).toBeTruthy();
  });

  it("move pelas setas do teclado", () => {
    render(<MimusChat rota="/mimo" />);
    const mascote = screen.getByRole("button", { name: "Abrir conversa com o Mimus" });
    fireEvent.keyDown(mascote, { key: "ArrowRight" });
    expect(JSON.parse(localStorage.getItem("mimo:mimus-posicao")!)).toEqual({ x: 24, y: 12 });
  });

  it("fecha pelo X e devolve foco ao mascote", async () => {
    render(<MimusChat rota="/mimo" />);
    const mascote = screen.getByRole("button", { name: "Abrir conversa com o Mimus" });
    await userEvent.click(mascote);
    await userEvent.click(screen.getByRole("button", { name: "Fechar conversa do Mimus" }));
    await waitFor(() => expect(screen.queryByLabelText("Pergunte ao Mimus")).toBeNull());
    expect(document.activeElement).toBe(mascote);
  });

  it("reposiciona abaixo da toolbar no celular e após resize", async () => {
    Object.defineProperty(window, "innerWidth", { value: 390, writable: true });
    Object.defineProperty(window, "innerHeight", { value: 844, writable: true });
    const toolbar = document.createElement("div");
    toolbar.dataset.mimoToolbar = "";
    toolbar.getBoundingClientRect = () => ({ bottom: 218 }) as DOMRect;
    document.body.append(toolbar);
    render(<MimusChat rota="/mimo" />);
    const mascote = screen.getByRole("button", { name: "Abrir conversa com o Mimus" });
    await waitFor(() => expect(mascote.style.top).toBe("230px"));

    toolbar.getBoundingClientRect = () => ({ bottom: 240 }) as DOMRect;
    Object.defineProperty(window, "innerHeight", { value: 300, writable: true });
    fireEvent(window, new Event("resize"));
    await waitFor(() => expect(mascote.hidden).toBe(true));
    expect(mascote.style.top).toBe("");
    toolbar.remove();
  });

  it("não usa rolagem suave quando reduzir movimento está ativo", async () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    perguntar.mockResolvedValue({ resposta: "Resposta." });
    render(<MimusChat rota="/mimo" />);
    const mascote = screen.getByRole("button", { name: "Abrir conversa com o Mimus" });
    await userEvent.click(mascote);
    await userEvent.type(screen.getByLabelText("Pergunte ao Mimus"), "Ajuda");
    await userEvent.click(screen.getByRole("button", { name: "Enviar pergunta" }));
    await screen.findByText("Resposta.");
    expect(Element.prototype.scrollIntoView).toHaveBeenLastCalledWith({
      behavior: "auto",
      block: "nearest",
    });
  });
});
