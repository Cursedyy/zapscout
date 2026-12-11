import { beforeEach, expect, it, vi } from "vitest";

type Linha = { id: string; user_id: string; tipo: string; token: string | null; status: string };
const f = vi.hoisted(() => ({
  exigir: vi.fn(),
  status: vi.fn(),
  init: vi.fn(),
  listar: vi.fn(),
  rpc: vi.fn(),
  linha: null as Linha | null,
  ativos: [] as { id: string }[],
  updates: [] as { valores: Record<string, unknown>; filtros: [string, string, unknown][] }[],
}));
vi.mock("./mimo-leads.server", () => ({ exigirMimo: f.exigir }));
vi.mock("./whatsapp.functions", () => ({ publicWebhookUrl: () => "https://example.test/webhook" }));
vi.mock("./uazapi.server", async (original) => ({
  ...(await original<typeof import("./uazapi.server")>()),
  uazStatus: f.status,
  uazInitInstance: f.init,
  uazListarInstancias: f.listar,
}));

/** Banco sintético: aplica os filtros eq/is da atualização sobre a única linha do espaço. */
function tabela(nome: string) {
  const filtros: [string, string, unknown][] = [];
  let valores: Record<string, unknown> | null = null;
  const confere = () =>
    !!f.linha &&
    filtros.every(([op, col, v]) => {
      const atual = (f.linha as Record<string, unknown>)[col];
      return op === "is" ? atual === v : atual === v;
    });
  const q = {
    select: () => q,
    eq: (col: string, v: unknown) => (filtros.push(["eq", col, v]), q),
    is: (col: string, v: unknown) => (filtros.push(["is", col, v]), q),
    update: (v: Record<string, unknown>) => ((valores = v), q),
    maybeSingle: async () => {
      if (nome !== "uazapi_instancias") return { data: null, error: null };
      if (!valores) return { data: confere() ? f.linha : null, error: null };
      f.updates.push({ valores, filtros: [...filtros] });
      if (!confere()) return { data: null, error: null };
      Object.assign(f.linha as Linha, valores);
      return { data: { id: (f.linha as Linha).id }, error: null };
    },
    then: (resolve: (r: unknown) => unknown) =>
      Promise.resolve({
        data: nome === "mimo_whatsapp_vinculos" ? f.ativos : [],
        error: null,
      }).then(resolve),
  };
  return q;
}
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: tabela, rpc: f.rpc },
}));

import { renovarAuxiliar } from "./mimo-comercial-v2.server";
import { UazApiError } from "./uazapi.server";

const c = { userId: "ator", supabase: { from: tabela, rpc: f.rpc } } as unknown as Parameters<
  typeof renovarAuxiliar
>[0];
const ID = "11111111-1111-4111-8111-111111111111";
beforeEach(() => {
  vi.resetAllMocks();
  f.updates = [];
  f.ativos = [];
  f.exigir.mockResolvedValue({ empresaId: "empresa", papel: "administrador" });
  f.rpc.mockResolvedValue({ data: 2, error: null });
  f.linha = {
    id: ID,
    user_id: "ator",
    tipo: "comercial_1",
    token: "token-antigo",
    status: "disconnected",
  };
});

it("não mexe em espaço cujo token a UAZAPI ainda aceita", async () => {
  f.status.mockResolvedValue({ status: "disconnected" });
  expect(await renovarAuxiliar(c, ID)).toEqual({ id: ID, renovado: false });
  expect(f.init).not.toHaveBeenCalled();
  expect(f.updates).toHaveLength(0);
});

it("token recusado (401): cria conexão nova no mesmo espaço e troca o token", async () => {
  f.status.mockRejectedValue(new UazApiError("http", "/instance/status", 401));
  f.init.mockResolvedValue({ token: "token-novo" });
  expect(await renovarAuxiliar(c, ID)).toEqual({ id: ID, renovado: true });
  expect(f.init).toHaveBeenCalledWith(`mimo_${ID}`);
  expect(f.listar).not.toHaveBeenCalled();
  expect(f.linha).toMatchObject({ token: "token-novo", status: "disconnected" });
  // A marcação exige o token antigo: um espaço trocado no meio do caminho não é sobrescrito.
  expect(f.updates[0].filtros).toContainEqual(["eq", "token", "token-antigo"]);
});

it("outro erro da UAZAPI (fora do ar) não cria nada", async () => {
  f.status.mockRejectedValue(new UazApiError("tempo", "/instance/status"));
  await expect(renovarAuxiliar(c, ID)).rejects.toThrow();
  expect(f.init).not.toHaveBeenCalled();
  expect(f.linha?.token).toBe("token-antigo");
});

it("criação interrompida: adota a conexão que já existe na UAZAPI em vez de criar outra", async () => {
  f.linha = { ...(f.linha as Linha), token: null, status: "criacao_incerta" };
  f.listar.mockResolvedValue([
    { name: "outra", token: "x" },
    { name: `mimo_${ID}`, token: "token-perdido" },
  ]);
  expect(await renovarAuxiliar(c, ID)).toEqual({ id: ID, renovado: true });
  expect(f.init).not.toHaveBeenCalled();
  expect(f.linha).toMatchObject({ token: "token-perdido", status: "disconnected" });
});

it("criação interrompida sem conexão na UAZAPI: cria", async () => {
  f.linha = { ...(f.linha as Linha), token: null, status: "criacao_incerta" };
  f.listar.mockResolvedValue([]);
  f.init.mockResolvedValue({ token: "token-novo" });
  await renovarAuxiliar(c, ID);
  expect(f.linha).toMatchObject({ token: "token-novo", status: "disconnected" });
});

it("criação interrompida e lista da UAZAPI ilegível: não cria (evita conexão órfã)", async () => {
  f.linha = { ...(f.linha as Linha), token: null, status: "criacao_incerta" };
  f.listar.mockRejectedValue(new Error("404"));
  await expect(renovarAuxiliar(c, ID)).rejects.toThrow("Nada foi criado");
  expect(f.init).not.toHaveBeenCalled();
});

it("recusa espaço com número ativo, espaço que não é comercial e quem não é administrador", async () => {
  f.ativos = [{ id: "v" }];
  await expect(renovarAuxiliar(c, ID)).rejects.toThrow("número ativo");
  f.ativos = [];
  f.linha = { ...(f.linha as Linha), tipo: "principal" };
  await expect(renovarAuxiliar(c, ID)).rejects.toThrow("indisponível");
  f.exigir.mockResolvedValue({ empresaId: "empresa", papel: "gestor" });
  await expect(renovarAuxiliar(c, ID)).rejects.toThrow("administrador");
  expect(f.status).not.toHaveBeenCalled();
  expect(f.init).not.toHaveBeenCalled();
});
