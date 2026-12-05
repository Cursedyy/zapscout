// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const api = vi.hoisted(() => ({
  estado: vi.fn(),
  criar: vi.fn(),
  status: vi.fn(),
  ativarSec: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: { id: "gestor-sintetico" }, loading: false }),
}));
vi.mock("@/lib/mimo-comercial-v2.functions", () => ({
  painelNumerosMimo: async () => ({
    disponivel: false,
    motivo: "Configuração comercial pendente.",
  }),
  consultarAuxiliarMimo: vi.fn(),
  parearAuxiliarMimo: vi.fn(),
  criarAuxiliarMimo: vi.fn(),
  confirmarNumeroAuxiliarMimo: vi.fn(),
  configurarAvisosMimo: vi.fn(),
  ativarAvisosMimo: vi.fn(),
}));
vi.mock("@/lib/mimo-whatsapp.functions", () => ({
  estadoWhatsAppMimo: api.estado,
  conectarWhatsAppMimo: vi.fn(),
  ativarWhatsAppMimo: vi.fn(),
  pausarWhatsAppMimo: vi.fn(),
  trocarWhatsAppMimo: vi.fn(),
  criarWhatsAppSecundarioMimo: api.criar,
  statusWhatsAppSecundarioMimo: api.status,
  ativarWhatsAppSecundarioMimo: api.ativarSec,
}));
import { MimoWhatsAppPage } from "./mimo-whatsapp-page";

const LIMITE =
  "Não foi possível concluir a criação da instância. A UAZAPI (o serviço que conecta os WhatsApps) não deixou criar mais uma conexão.";
let client: QueryClient;
beforeEach(() => {
  vi.resetAllMocks();
  api.estado.mockResolvedValue({
    gestao: true,
    papel: "administrador",
    disponivel: true,
    compativel: true,
    vinculos: [],
    status: "connected",
    numero: "5553991280424",
    desafio: null,
    qrcode: null,
    erro: "",
  });
  api.status.mockResolvedValue({ status: "desconectado", qrcode: null, numero: null });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  client.clear();
});
const abrir = () =>
  render(
    <QueryClientProvider client={client}>
      <MimoWhatsAppPage />
    </QueryClientProvider>,
  );

it("mostra a falha da linha própria no cartão dela, em português e sem repetir a chamada", async () => {
  api.criar.mockRejectedValue(new Error(LIMITE));
  abrir();
  await userEvent.click(await screen.findByRole("button", { name: "Conectar WhatsApp próprio" }));
  expect((await screen.findByText(LIMITE)).getAttribute("role")).toBe("alert");
  expect(screen.queryByText(/\/instance\/init|\[429\]/)).toBeNull();
  expect(api.criar).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Conectar WhatsApp próprio" })).toHaveProperty(
    "disabled",
    false,
  );
});

it("mostra o QR e confirma o número depois da leitura", async () => {
  api.criar.mockResolvedValue({
    id: "i1",
    status: "connecting",
    qrcode: "data:image/png;base64,c2ludA==",
  });
  api.ativarSec.mockResolvedValue({ ativo: true });
  abrir();
  await userEvent.click(await screen.findByRole("button", { name: "Conectar WhatsApp próprio" }));
  expect(await screen.findByRole("img", { name: "QR Code do WhatsApp próprio" })).toBeTruthy();
  api.status.mockResolvedValue({ status: "connected", qrcode: null, numero: "5553999990000" });
  await userEvent.click(screen.getByRole("button", { name: "Já li o QR Code, atualizar" }));
  await screen.findByText("+5553999990000");
  expect(screen.queryByRole("img", { name: "QR Code do WhatsApp próprio" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Confirmar número para responder" }));
  expect(api.ativarSec).toHaveBeenCalledWith({ data: { numero: "5553999990000" } });
  await screen.findByText("Número próprio confirmado para respostas humanas.");
});
