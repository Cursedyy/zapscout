// @vitest-environment happy-dom
// Servidor simulado: nenhum link real é gerado.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ criar: vi.fn(), ok: vi.fn(), falha: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/mimo-pedido-publico.functions", () => ({ criarLinkPedidoMimo: s.criar }));
vi.mock("sonner", () => ({ toast: { success: s.ok, error: s.falha } }));

import { BotaoLinkPedidoLead } from "./mimo-link-pedido-botao";

const LEAD = "11111111-1111-4111-8111-111111111111";
const TOKEN = "a".repeat(64);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("BotaoLinkPedidoLead", () => {
  it("copia o link do lead e avisa que foi copiado", async () => {
    const user = userEvent.setup();
    const escrever = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    s.criar.mockResolvedValue({ token: TOKEN, expiraEm: "2026-12-10T15:00:00.000Z" });
    render(<BotaoLinkPedidoLead leadId={LEAD} />);
    await user.click(screen.getByRole("button", { name: "Gerar link de pedido" }));
    expect(s.criar).toHaveBeenCalledWith({ data: { leadId: LEAD } });
    expect(escrever).toHaveBeenCalledWith(
      `${window.location.origin}/mimo/pedido-publico?token=${TOKEN}`,
    );
    expect(await screen.findByText("Link copiado.")).toBeTruthy();
    expect(s.ok).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Gerar outro link" })).toBeTruthy();
  });

  it("mostra o link para copiar à mão quando a área de transferência falha", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("negado"));
    s.criar.mockResolvedValue({ token: TOKEN, expiraEm: "2026-12-10T15:00:00.000Z" });
    render(<BotaoLinkPedidoLead leadId={LEAD} />);
    await user.click(screen.getByRole("button", { name: "Gerar link de pedido" }));
    const campo = (await screen.findByLabelText("Link de pedido do lead")) as HTMLInputElement;
    expect(campo.value).toContain(`token=${TOKEN}`);
    expect(s.ok).not.toHaveBeenCalled();
  });

  it("avisa quando o servidor não gera o link", async () => {
    const user = userEvent.setup();
    s.criar.mockRejectedValue(new Error("Acesso negado."));
    render(<BotaoLinkPedidoLead leadId={LEAD} />);
    await user.click(screen.getByRole("button", { name: "Gerar link de pedido" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Não foi possível gerar o link",
    );
    expect(s.falha).toHaveBeenCalled();
  });
});
