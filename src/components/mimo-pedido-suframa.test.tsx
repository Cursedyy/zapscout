// @vitest-environment happy-dom
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { expect, it, vi } from "vitest";
const { enviar } = vi.hoisted(() => ({ enviar: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/mimo-suframa.functions", () => ({
  enviarComprovanteSuframa: enviar,
  abrirComprovanteSuframa: vi.fn(),
}));
import { SuframaPedido } from "./mimo-pedido-suframa";
import { suframaSchema, type Suframa } from "@/lib/mimo-pedido";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const ID = "00000000-0000-4000-8000-000000000009";
it("marca, recusa arquivo que não é PDF e anexa o PDF", async () => {
  enviar.mockResolvedValue({ id: ID });
  let valor: Suframa | undefined;
  function Tela() {
    const [v, set] = useState<Suframa | undefined>();
    valor = v;
    return <SuframaPedido leadId={ID} valor={v} desconto={0} editavel onChange={set} />;
  }
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(<Tela />));
  await act(async () => el.querySelector<HTMLInputElement>("[type=checkbox]")!.click());
  expect(valor).toEqual({ inscricao: "", bps: 700 });
  const escolher = async (texto: string) => {
    const campo = el.querySelector<HTMLInputElement>("[type=file]")!;
    Object.defineProperty(campo, "files", {
      configurable: true,
      value: [new File([texto], "comprovante.pdf")],
    });
    await act(async () => {
      campo.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
    });
  };
  await escolher("texto qualquer");
  expect(el.querySelector("[role=alert]")?.textContent).toMatch(/PDF/);
  expect(enviar).not.toHaveBeenCalled();
  await escolher("%PDF-1.7 teste");
  expect(valor?.comprovante).toEqual({ id: ID, nome: "comprovante.pdf" });
  expect(suframaSchema.safeParse(valor).success).toBe(true);
  expect(el.textContent).toContain("Trocar");
  await act(async () => root.unmount());
});
