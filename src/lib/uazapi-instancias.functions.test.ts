import { beforeEach, expect, it, vi } from "vitest";
import { UazApiError } from "./uazapi.server";

const f = vi.hoisted(() => ({ init: vi.fn(), connect: vi.fn(), webhook: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (h: unknown) => h };
    return b;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("./whatsapp.functions", () => ({
  publicWebhookUrl: () => "https://app.example.invalid/w",
}));
vi.mock("./uazapi.server", async (original) => ({
  ...(await original<typeof import("./uazapi.server")>()),
  uazInitInstance: f.init,
  uazConnect: f.connect,
  uazUpdateWebhook: f.webhook,
}));
import { garantirInstanciaExtra } from "./uazapi-instancias.functions";

type Chamada = { metodo: string; args: unknown[] };
/** Fake Supabase table: every chained call is recorded; maybeSingle answers from the queue. */
function banco(respostas: { data: unknown; error?: unknown }[]) {
  const chamadas: Chamada[] = [];
  const cadeia: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "update", "insert"])
    cadeia[m] = (...args: unknown[]) => (chamadas.push({ metodo: m, args }), cadeia);
  cadeia.maybeSingle = async () => {
    const r = respostas.shift() ?? { data: null };
    return { data: r.data, error: r.error ?? null };
  };
  const db = { from: () => cadeia } as never;
  return { db, chamadas };
}
const linha = (token: string | null) => ({ id: "i1", token, status: "disconnected", numero: null });

beforeEach(() => {
  vi.resetAllMocks();
  f.webhook.mockResolvedValue(undefined);
  f.connect.mockResolvedValue({ status: "connecting", qrcode: "data:image/png;base64,c2ludA==" });
});

it("reutiliza a instância já salva do membro sem criar outra no provedor", async () => {
  const { db } = banco([{ data: linha("token-salvo") }]);
  const r = await garantirInstanciaExtra(db, "usuario-sintetico", "secundaria");
  expect(f.init).not.toHaveBeenCalled();
  expect(f.connect).toHaveBeenCalledWith("token-salvo");
  expect(r).toEqual({ id: "i1", status: "connecting", qrcode: "data:image/png;base64,c2ludA==" });
});

it("cria uma única instância quando o membro ainda não tem nenhuma", async () => {
  f.init.mockResolvedValue({ token: "token-novo" });
  const { db, chamadas } = banco([{ data: null }, { data: linha("token-novo") }]);
  await garantirInstanciaExtra(db, "usuario-sintetico", "secundaria");
  expect(f.init).toHaveBeenCalledTimes(1);
  expect(chamadas.some((c) => c.metodo === "insert")).toBe(true);
  expect(f.connect).toHaveBeenCalledWith("token-novo");
});

it("429 ao criar vira mensagem em português, sem texto técnico e sem nova tentativa", async () => {
  f.init.mockRejectedValue(new UazApiError("http", "/instance/init", 429));
  const { db, chamadas } = banco([{ data: null }]);
  const erro = await garantirInstanciaExtra(db, "usuario-sintetico", "secundaria").catch((e) => e);
  expect(erro.message).toContain("limite de conexões do plano");
  expect(erro.message).not.toMatch(/\/instance\/init|\[429\]|http/);
  expect(f.init).toHaveBeenCalledTimes(1);
  expect(f.connect).not.toHaveBeenCalled();
  expect(chamadas.some((c) => c.metodo === "insert" || c.metodo === "update")).toBe(false);
});

it("429 com causa de capacidade informada pelo provedor diz que o plano chegou ao limite", async () => {
  f.init.mockRejectedValue(
    new UazApiError("http", "/instance/init", 429, false, "limite_instancias"),
  );
  const { db } = banco([{ data: null }]);
  await expect(garantirInstanciaExtra(db, "u", "secundaria")).rejects.toThrow(
    "chegou ao limite de conexões",
  );
});

it("recria somente quando o provedor não reconhece mais o token salvo, com gravação condicional", async () => {
  f.connect
    .mockRejectedValueOnce(new UazApiError("http", "/instance/connect", 401))
    .mockResolvedValueOnce({ status: "connecting", qrcode: null });
  f.init.mockResolvedValue({ token: "token-novo" });
  const { db, chamadas } = banco([{ data: linha("token-apagado") }, { data: linha("token-novo") }]);
  const r = await garantirInstanciaExtra(db, "u", "secundaria");
  expect(f.init).toHaveBeenCalledTimes(1);
  expect(chamadas).toContainEqual({ metodo: "eq", args: ["token", "token-apagado"] });
  expect(f.connect).toHaveBeenLastCalledWith("token-novo");
  expect(r.status).toBe("connecting");
});

it("não substitui token quando outra tentativa já gravou um novo", async () => {
  f.connect.mockRejectedValueOnce(new UazApiError("http", "/instance/connect", 404));
  f.init.mockResolvedValue({ token: "token-novo" });
  const { db } = banco([{ data: linha("token-apagado") }, { data: null }]);
  await expect(garantirInstanciaExtra(db, "u", "secundaria")).rejects.toThrow("Atualize o status");
  expect(f.connect).toHaveBeenCalledTimes(1);
});

it("outras falhas do pareamento não recriam instância", async () => {
  f.connect.mockRejectedValue(new UazApiError("http", "/instance/connect", 500));
  const { db } = banco([{ data: linha("token-salvo") }]);
  await expect(garantirInstanciaExtra(db, "u", "secundaria")).rejects.toThrow(
    "Não foi possível concluir o pareamento",
  );
  expect(f.init).not.toHaveBeenCalled();
});
