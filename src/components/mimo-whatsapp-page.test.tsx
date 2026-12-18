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
  painel: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/mimo/carteira">{children}</a>,
}));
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
  renovarEspacoMimo: vi.fn(),
  configurarAvisosMimo: vi.fn(),
  ativarAvisosMimo: vi.fn(),
}));
vi.mock("@/lib/mimo-central-disparos.functions", () => ({
  painelCentralDisparosMimo: (...a: unknown[]) => api.painel(...a),
  statusChipsCentralMimo: async () => ({}),
  configurarChipCentralMimo: vi.fn(),
  aposentarChipCentralMimo: vi.fn(),
  estadoCampanhaCentralMimo: vi.fn(),
  editarCampanhaCentralMimo: vi.fn(),
  prepararImagemCampanhaMimo: vi.fn(),
  imagemCampanhaMimo: vi.fn(),
  trocarChipCampanhaCentralMimo: vi.fn(),
  moverFilaCentralMimo: vi.fn(),
  dividirFilaCentralMimo: vi.fn(),
  encerrarCampanhaCentralMimo: vi.fn(),
  listaSairCentralMimo: async () => [],
  removerSairCentralMimo: vi.fn(),
  aquecimentoAteCentralMimo: vi.fn(),
  interpretarComandoCentralMimo: vi.fn(),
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
  criarWhatsAppSecundarioMimo: vi.fn(async () => ({ status: "desconectado", qrcode: null })),
  statusWhatsAppSecundarioMimo: vi.fn(async () => ({
    status: "desconectado",
    qrcode: null,
    numero: null,
  })),
  ativarWhatsAppSecundarioMimo: vi.fn(async () => ({ ativo: true })),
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
  api.painel.mockResolvedValue({ disponivel: false, motivo: "Central sintética." });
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

const chip = {
  id: "chip-a",
  numero: "5511900000001",
  final: "0001",
  apelido: "",
  ativo: true,
  aposentadoEm: null,
  pausado: false,
  janela: null,
  aquecendo: false,
  redesAgente: true,
  noAquecimento: true,
  campanhas: [],
  enviadosHoje: 3,
  limiteHoje: 5,
  fila: 40,
  respostas: 2,
  conversasEquipe: 1,
  esperaEquipe: null,
  sair: 0,
  recusas: 0,
  ultimoErro: "",
  risco: { nivel: "baixo", motivos: [] },
};
const campanha = {
  id: "camp-a",
  nome: "Rede sintética",
  vinculo_id: "chip-a",
  estado: "ativa",
  limite_diario: 5,
  janela: null,
  mensagem: "Oi. Responda SAIR para não receber.",
  aviso: "",
  fila: 40,
  enviadas: 3,
  falhas: 0,
  puladas: 0,
  sair: 0,
};
it("administrador vê a central em abas: visão geral e campanhas em tabela", async () => {
  api.estado.mockResolvedValue({
    ...base,
    papel: "administrador",
    status: "connected",
    numero: "5511900000009",
    qrcode: null,
    conversaPessoalDisponivel: true,
    desafio: "d",
    vinculos: [
      {
        id: "v",
        numero: "5511900000009",
        ativo: true,
        minhaConexao: true,
        confirmadoEm: "2026-12-01T12:00:00Z",
      },
    ],
  });
  api.painel.mockResolvedValue({
    disponivel: true,
    podeEditar: false,
    porChip: true,
    aquecimento: { ativo: false, ate: null },
    chips: [chip],
    campanhas: [campanha],
    auditoria: [],
  });
  abrir();
  expect(await screen.findByRole("tab", { name: "Visão geral", selected: true })).toBeTruthy();
  expect(await screen.findByText("Enviados hoje")).toBeTruthy();
  expect(screen.getByText("Chip 1: 1 conversa(s) esperando a equipe")).toBeTruthy();
  await userEvent.setup().click(screen.getByRole("tab", { name: /Campanhas/ }));
  const tabela = await screen.findByRole("table", { name: "Campanhas" });
  expect(tabela.textContent).toContain("Rede sintética");
  expect(screen.queryByRole("button", { name: /Mais ações/ })).toBeNull();
});
it("Reconectar na aba Chips leva para Números e conexão", async () => {
  api.estado.mockResolvedValue({
    ...base,
    papel: "administrador",
    status: "connected",
    numero: "5511900000009",
    qrcode: null,
    conversaPessoalDisponivel: true,
    desafio: "d",
    vinculos: [
      {
        id: "v",
        numero: "5511900000009",
        ativo: true,
        minhaConexao: true,
        confirmadoEm: "2026-12-01T12:00:00Z",
      },
    ],
  });
  api.painel.mockResolvedValue({
    disponivel: true,
    podeEditar: true,
    porChip: true,
    aquecimento: { ativo: false, ate: null },
    chips: [chip],
    campanhas: [campanha],
    auditoria: [],
  });
  abrir();
  const user = userEvent.setup();
  await user.click(await screen.findByRole("tab", { name: /Chips/ }));
  await user.click(await screen.findByRole("button", { name: "Reconectar" }));
  expect(
    await screen.findByRole("tab", { name: "Números e conexão", selected: true }),
  ).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Números de disparo" })).toBeTruthy();
});
