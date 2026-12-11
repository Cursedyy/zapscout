// @vitest-environment happy-dom
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const api = vi.hoisted(() => ({
  estado: vi.fn(),
  conectar: vi.fn(),
  ativar: vi.fn(),
  pausar: vi.fn(),
  trocar: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "gestor-sintetico" }, loading: false }) }));
vi.mock('@/lib/mimo-comercial-v2.functions', () => ({
  painelNumerosMimo: async () => ({disponivel:false,motivo:'Configuração comercial pendente.'}),
  consultarAuxiliarMimo: vi.fn(), parearAuxiliarMimo: vi.fn(), criarAuxiliarMimo: vi.fn(),
  confirmarNumeroAuxiliarMimo: vi.fn(), configurarAvisosMimo: vi.fn(), ativarAvisosMimo: vi.fn(),
}));
vi.mock("@/lib/mimo-central-disparos.functions", () => ({
  painelCentralDisparosMimo: async () => ({ disponivel: false, motivo: "Central sintética." }),
  statusChipsCentralMimo: async () => ({}),
  configurarChipCentralMimo: vi.fn(), aposentarChipCentralMimo: vi.fn(),
  estadoCampanhaCentralMimo: vi.fn(), editarCampanhaCentralMimo: vi.fn(),
  trocarChipCampanhaCentralMimo: vi.fn(), moverFilaCentralMimo: vi.fn(),
  dividirFilaCentralMimo: vi.fn(), encerrarCampanhaCentralMimo: vi.fn(),
  listaSairCentralMimo: async () => [], removerSairCentralMimo: vi.fn(),
  aquecimentoAteCentralMimo: vi.fn(), interpretarComandoCentralMimo: vi.fn(),
}));
vi.mock("@/lib/mimo-aquecimento.functions", () => ({
  painelAquecimentoMimo: async () => ({ disponivel: false, motivo: "sintético" }),
  configurarAquecimentoMimo: async () => ({}),
}));
vi.mock("@/lib/mimo-whatsapp.functions", () => ({
  estadoWhatsAppMimo: api.estado,
  conectarWhatsAppMimo: api.conectar,
  ativarWhatsAppMimo: api.ativar,
  pausarWhatsAppMimo: api.pausar,
  trocarWhatsAppMimo: api.trocar,
  criarWhatsAppSecundarioMimo: vi.fn(async () => ({ status: "desconectado", qrcode: null })), statusWhatsAppSecundarioMimo: vi.fn(async () => ({ status: "desconectado", qrcode: null, numero: null })), ativarWhatsAppSecundarioMimo: vi.fn(async () => ({ ativo: true })),
}));
import { MimoWhatsAppPage } from "./mimo-whatsapp-page";
const base = {
  gestao: true,
  disponivel: true,
  compativel: true,
  vinculos: [],
  status: "connecting",
  numero: null,
  desafio: null,
  qrcode: "data:image/png;base64,c3ludGhldGlj",
  erro: "",
};
let client: QueryClient;
beforeEach(() => {
  vi.resetAllMocks();
  api.estado.mockResolvedValue(base);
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
it("mostra QR que chegou pela consulta de status sem exigir outro pareamento", async () => {
  abrir();
  expect(
    await screen.findByRole("img", { name: "QR Code para conectar o WhatsApp da sua conta" }),
  ).toBeTruthy();
  expect(api.conectar).not.toHaveBeenCalled();
});
it("remove QR depois que status confirma conexão", async () => {
  abrir();
  await screen.findByRole("img", { name: "QR Code para conectar o WhatsApp da sua conta" });
  api.estado.mockResolvedValue({
    ...base,
    status: "connected",
    qrcode: null,
    numero: "5511999999999",
    desafio: "sintetico",
  });
  await userEvent.click(screen.getByRole("button", { name: "Atualizar status" }));
  await screen.findByText("Número conectado: +5511999999999");
  expect(
    screen.queryByRole("img", { name: "QR Code para conectar o WhatsApp da sua conta" }),
  ).toBeNull();
  expect(api.ativar).not.toHaveBeenCalled();
});
it("oferece troca com sessão conectada mesmo quando a captura foi pausada", async () => {
  api.estado.mockResolvedValue({
    ...base,
    status: "connected",
    qrcode: null,
    numero: "5511999999999",
    desafio: "sintetico",
  });
  abrir();
  await userEvent.click(await screen.findByRole("button", { name: "Trocar número" }));
  expect(await screen.findByRole("alertdialog")).toBeTruthy();
  expect(api.trocar).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(api.trocar).not.toHaveBeenCalled();
  expect(api.conectar).not.toHaveBeenCalled();
});
it("após confirmar a troca exibe o QR do novo pareamento sem ativar serviços", async () => {
  api.estado.mockResolvedValue({
    ...base,
    status: "connected",
    qrcode: null,
    numero: "5511999999999",
    desafio: "sintetico",
  });
  api.trocar.mockImplementation(async () => {
    api.estado.mockResolvedValue(base);
    return { status: "connecting", qrcode: base.qrcode };
  });
  abrir();
  await userEvent.click(await screen.findByRole("button", { name: "Trocar número" }));
  await userEvent.click(screen.getByRole("button", { name: "Desconectar e gerar QR Code" }));
  expect(
    await screen.findByRole("img", { name: "QR Code para conectar o WhatsApp da sua conta" }),
  ).toBeTruthy();
  expect(api.trocar).toHaveBeenCalledWith({
    data: { numero: "5511999999999", desafio: "sintetico", confirmado: true },
  });
  expect(api.ativar).not.toHaveBeenCalled();
});
