import { afterEach, beforeEach, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  handler: null as null | ((v: { request: Request }) => Promise<Response>),
  donos: { "token-a": "conta-a", "token-b": "conta-b" } as Record<string, string>,
  mimo: vi.fn(async () => true),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (o: { server: { handlers: { POST: typeof estado.handler } } }) => {
    estado.handler = o.server.handlers.POST;
    return {};
  },
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
vi.mock("@/lib/ia.server", () => ({ bufferizarMensagemIA: vi.fn() }));
vi.mock("@/lib/webhook-dispatch.server", () => ({ dispararWebhooksServer: vi.fn() }));
vi.mock("@/lib/ia-inbound-lead.server", () => ({ criarLeadRecebidoIA: vi.fn() }));
vi.mock("@/lib/ia-numeros-ignorados.server", () => ({ contatoIgnoradoIA: vi.fn() }));
vi.mock("@/lib/mimo-whatsapp.server", () => ({ receberWhatsappMimo: estado.mimo }));
vi.mock("@/lib/uazapi-resolve.server", () => ({
  resolveInstanciaPorToken: async (token: string) => ({
    userId: estado.donos[token],
    instanciaId: null,
  }),
}));

import "@/routes/api/public/uazapi-webhook";
import { uazSendMedia, uazSendText } from "./uazapi.server";
import { registrarWebhookPerfil, segredoDaInstancia } from "./uazapi-webhook-registro.server";

const GLOBAL = "segredo-global-sintetico";
const fetchMock = vi.fn(
  async (_url: string, _init: RequestInit) => new Response("{}", { status: 200 }),
);
const proprio = {
  id: "conta-a",
  wa_provider: "uazapi",
  wa_method: "apikey",
  wa_server_url: "https://servidor-do-usuario.example/",
  uazapi_instance_token: "token-a",
};

beforeEach(() => {
  vi.stubEnv("UAZAPI_WEBHOOK_SECRET", GLOBAL);
  vi.stubEnv("UAZAPI_BASE_URL", "https://zapscout-uaz.example");
  vi.stubEnv("PUBLIC_APP_URL", "https://app.example");
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const urlRegistrada = () => JSON.parse(String(fetchMock.mock.calls[0][1].body)).url as string;
const receber = (segredo: string, token = "token-a") =>
  estado.handler!({
    request: new Request(`https://app.example/api/public/uazapi-webhook?secret=${segredo}`, {
      method: "POST",
      body: JSON.stringify({ event: "messages", token, message: { id: "m1", text: "oi" } }),
    }),
  });

it("API Key própria registra no servidor do usuário, sem revelar o segredo global", async () => {
  await registrarWebhookPerfil(proprio);
  expect(fetchMock.mock.calls[0][0]).toBe("https://servidor-do-usuario.example/webhook");
  expect(urlRegistrada()).toContain(segredoDaInstancia("conta-a", "token-a"));
  expect(JSON.stringify(fetchMock.mock.calls)).not.toContain(GLOBAL);
});

it("QR Code continua no servidor do ZapScout com o segredo global", async () => {
  await registrarWebhookPerfil({ ...proprio, wa_method: "qrcode", wa_server_url: null });
  expect(fetchMock.mock.calls[0][0]).toBe("https://zapscout-uaz.example/webhook");
  expect(urlRegistrada()).toContain(GLOBAL);
});

it.each([
  ["sem token", { ...proprio, uazapi_instance_token: null }],
  ["Evolution", { ...proprio, wa_provider: "evolution" }],
  ["API Key sem servidor", { ...proprio, wa_server_url: null }],
])("recusa %s sem chamar servidor nenhum", async (_nome, perfil) => {
  await expect(registrarWebhookPerfil(perfil)).rejects.toThrow();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("não registra API Key própria quando falta o segredo global", async () => {
  vi.stubEnv("UAZAPI_WEBHOOK_SECRET", "");
  await expect(registrarWebhookPerfil(proprio)).rejects.toThrow();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("evento com o segredo da própria instância é aceito", async () => {
  expect((await receber(segredoDaInstancia("conta-a", "token-a"))).status).toBe(200);
  expect(estado.mimo).toHaveBeenCalledOnce();
});

it.each([
  ["de outra instância", "conta-a", "token-a"],
  ["de outra conta que cadastrou o mesmo token", "conta-a", "token-b"],
])("segredo %s não forja evento", async (_nome, conta, token) => {
  expect((await receber(segredoDaInstancia(conta, token), "token-b")).status).toBe(401);
  expect(estado.mimo).not.toHaveBeenCalled();
});

it("texto e mídia da IA saem pelo servidor do usuário", async () => {
  const servidor = proprio.wa_server_url;
  await uazSendText("token-a", "5511987654321", "oi", { servidor });
  await uazSendMedia("token-a", "5511987654321", "https://arquivo.example/a.png", { servidor });
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "https://servidor-do-usuario.example/send/text",
    "https://servidor-do-usuario.example/send/media",
  ]);
});

it.each(["", "incorreto", `i${"0".repeat(64)}`])(
  "segredo inválido %j é recusado",
  async (segredo) => {
    expect((await receber(segredo)).status).toBe(401);
    expect(estado.mimo).not.toHaveBeenCalled();
  },
);
