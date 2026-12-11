// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({
  painel: vi.fn(),
  consultar: vi.fn(),
  parear: vi.fn(),
  criar: vi.fn(),
  confirmar: vi.fn(),
  renovar: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/mimo-comercial-v2.functions", () => ({
  painelNumerosMimo: api.painel,
  consultarAuxiliarMimo: api.consultar,
  parearAuxiliarMimo: api.parear,
  criarAuxiliarMimo: api.criar,
  confirmarNumeroAuxiliarMimo: api.confirmar,
  renovarEspacoMimo: api.renovar,
}));
vi.mock("./mimo-aquecimento-chips", () => ({ MimoAquecimentoChips: () => null }));
import { MimoNumerosDisparo } from "./mimo-numeros-disparo";

const QR = "data:image/png;base64,c3ludGhldGlj";
const painel = (extra: Partial<{ instancias: unknown[]; vinculos: unknown[] }> = {}) => ({
  disponivel: true,
  instancias: [],
  vinculos: [],
  avisos: [],
  membros: [],
  workerAtivo: false,
  ...extra,
});
let client: QueryClient;
beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
});
const abrir = (administrador = true) =>
  render(
    <QueryClientProvider client={client}>
      <MimoNumerosDisparo administrador={administrador} />
    </QueryClientProvider>,
  );

it("cria o espaço livre, mostra o QR e confirma o chip como entrada", async () => {
  api.painel.mockResolvedValue(
    painel({
      instancias: [
        { id: "c3", nome: "comercial_3", tipo: "comercial_3", status: "criacao_incerta" },
      ],
    }),
  );
  api.criar.mockResolvedValue({ id: "novo" });
  api.consultar.mockResolvedValueOnce({
    status: "disconnected",
    numero: null,
    qrcode: QR,
    desafio: null,
  });
  api.parear.mockResolvedValue({ status: "connecting", qrcode: QR });
  abrir();
  await userEvent.click(await screen.findByRole("button", { name: "Conectar número de disparo" }));
  expect(api.criar).toHaveBeenCalledWith({ data: { slot: "comercial_1" } });
  expect(api.parear).toHaveBeenCalledWith({ data: { id: "novo", finalidade: "entrada" } });
  expect(await screen.findByRole("img", { name: "QR Code do chip de disparo" })).toBeTruthy();

  api.consultar.mockResolvedValue({
    status: "connected",
    numero: "5553999990000",
    qrcode: null,
    desafio: "d",
  });
  expect(await screen.findByText("+5553999990000", {}, { timeout: 6000 })).toBeTruthy();
  const usar = screen.getByRole("button", { name: "Usar como número de disparo" });
  expect((usar as HTMLButtonElement).disabled).toBe(true);
  await userEvent.click(screen.getByRole("checkbox"));
  api.confirmar.mockResolvedValue({ id: "v1" });
  await userEvent.click(usar);
  expect(api.confirmar).toHaveBeenCalledWith({
    data: {
      id: "novo",
      finalidade: "entrada",
      numero: "5553999990000",
      desafio: "d",
      confirmado: true,
    },
  });
  expect(await screen.findByText(/está pronto/)).toBeTruthy();
}, 15000);

it("reaproveita um espaço já criado sem criar outro e pula o QR se o chip já está conectado", async () => {
  api.painel.mockResolvedValue(
    painel({
      instancias: [{ id: "c1", nome: "comercial_1", tipo: "comercial_1", status: "connected" }],
    }),
  );
  api.renovar.mockResolvedValue({ id: "c1", renovado: false });
  api.consultar.mockResolvedValue({
    status: "connected",
    numero: "5553988880000",
    qrcode: null,
    desafio: "x",
  });
  abrir();
  await userEvent.click(await screen.findByRole("button", { name: "Conectar número de disparo" }));
  expect(api.renovar).toHaveBeenCalledWith({ data: { id: "c1" } });
  expect(api.criar).not.toHaveBeenCalled();
  expect(api.parear).not.toHaveBeenCalled();
  expect(await screen.findByRole("button", { name: "Usar como número de disparo" })).toBeTruthy();
});

it("lista os chips de disparo e não lista o número da IA nem o de vendedor", async () => {
  api.painel.mockResolvedValue(
    painel({
      vinculos: [
        {
          id: "ia",
          instancia_id: null,
          numero_comercial: "5553911110000",
          finalidade: "entrada",
          ativo: true,
          confirmado_em: "2026-11-01",
        },
        {
          id: "vend",
          instancia_id: "b",
          numero_comercial: "5553922220000",
          finalidade: "fechamento",
          ativo: true,
          confirmado_em: "2026-11-02",
        },
        {
          id: "chip",
          instancia_id: "a",
          numero_comercial: "5553933330000",
          finalidade: "entrada",
          ativo: true,
          confirmado_em: "2026-12-11",
        },
      ],
    }),
  );
  abrir(false);
  expect(await screen.findByText("Chip 1 · +5553933330000")).toBeTruthy();
  expect(screen.queryByText(/5553911110000/)).toBeNull();
  expect(screen.queryByText(/5553922220000/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Conectar número de disparo" })).toBeNull();
});

it("recupera o espaço antes de usá-lo e mostra o erro da UAZAPI sem abrir o QR", async () => {
  api.painel.mockResolvedValue(
    painel({
      instancias: [{ id: "c1", nome: "comercial_1", tipo: "comercial_1", status: "disconnected" }],
    }),
  );
  api.renovar.mockRejectedValue(new Error("Limite da UAZAPI"));
  abrir();
  await userEvent.click(await screen.findByRole("button", { name: "Conectar número de disparo" }));
  expect(await screen.findByText("Limite da UAZAPI")).toBeTruthy();
  expect(api.consultar).not.toHaveBeenCalled();
  expect(api.parear).not.toHaveBeenCalled();
});
