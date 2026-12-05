import { beforeEach, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({
  exigir: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  status: vi.fn(),
  webhook: vi.fn(),
}));
vi.mock("./mimo-leads.server", () => ({ exigirMimo: f.exigir }));
vi.mock("./whatsapp.functions", () => ({
  publicWebhookUrl: () => "https://example.invalid/webhook",
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: f.from, rpc: f.rpc },
}));
vi.mock("./uazapi.server", async (original) => ({
  ...(await original<typeof import("./uazapi.server")>()),
  uazStatus: f.status,
  uazUpdateWebhook: f.webhook,
}));
import { ativarConexaoSecundariaMimo } from "./mimo-whatsapp-conexao.server";
import { hashTokenMimo } from "./mimo-whatsapp";

const numero = "5511999999999";
const context = { userId: "ator", supabase: {} } as Parameters<
  typeof ativarConexaoSecundariaMimo
>[0];
const nova = {
  id: "b",
  user_id: "ator",
  tipo: "secundaria",
  token: "token-novo",
  created_at: "2026-12-05",
};
type Row = typeof nova;

// Model filtering, ordering and singular-result errors, including production duplicates.
function banco(rows: Row[], error: unknown = null) {
  f.from.mockImplementation(() => {
    let selected = [...rows];
    const orders: { key: keyof Row; ascending: boolean }[] = [];
    let count = Infinity;
    const q = {
      select: () => q,
      eq: (key: keyof Row, value: string) => {
        selected = selected.filter((r) => r[key] === value);
        return q;
      },
      order: (key: keyof Row, options: { ascending: boolean }) => {
        orders.push({ key, ...options });
        return q;
      },
      limit: (n: number) => {
        count = n;
        return q;
      },
      maybeSingle: async () => {
        selected.sort((a, b) => {
          for (const o of orders) {
            const cmp = a[o.key].localeCompare(b[o.key]) * (o.ascending ? 1 : -1);
            if (cmp) return cmp;
          }
          return 0;
        });
        selected = selected.slice(0, count);
        return error || selected.length > 1
          ? { data: null, error: error ?? { code: "PGRST116" } }
          : { data: selected[0] ?? null, error: null };
      },
    };
    return q;
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  f.exigir.mockResolvedValue({ empresaId: "empresa", papel: "administrador" });
  f.status.mockResolvedValue({ status: "connected", profileNumber: numero });
  f.rpc.mockResolvedValue({ error: null });
  banco([nova]);
});

it.each(["administrador", "gestor"])(
  "%s confirma a mais recente entre duplicatas, restrita ao próprio usuário e tipo",
  async (papel) => {
    f.exigir.mockResolvedValue({ empresaId: "empresa", papel });
    banco([
      { ...nova, id: "antiga", token: "token-antigo", created_at: "2026-12-04" },
      { ...nova, id: "a", token: "token-empate" },
      nova,
      { ...nova, id: "outro", user_id: "outro", created_at: "2026-12-06" },
      { ...nova, id: "prospeccao", tipo: "prospeccao", created_at: "2026-12-06" },
    ]);
    await expect(ativarConexaoSecundariaMimo(context, numero)).resolves.toEqual({
      ativo: true,
      numero,
    });
    expect(f.status).toHaveBeenCalledWith(nova.token, expect.any(AbortSignal));
    expect(f.webhook).toHaveBeenCalledWith(
      nova.token,
      "https://example.invalid/webhook",
      ["messages"],
      { incluirEnviosApi: true },
    );
    expect(f.rpc).toHaveBeenCalledWith("mimo_comercial_vincular", {
      _empresa: "empresa",
      _ator: "ator",
      _instancia: nova.id,
      _hash: await hashTokenMimo(nova.token),
      _numero: numero,
      _finalidade: "fechamento",
    });
  },
);

it.each(["vendedor", "marketing", "administrativo"])("recusa confirmação por %s", async (papel) => {
  f.exigir.mockResolvedValue({ empresaId: "empresa", papel });
  await expect(ativarConexaoSecundariaMimo(context, numero)).rejects.toThrow();
  expect(f.from).not.toHaveBeenCalled();
  expect(f.rpc).not.toHaveBeenCalled();
});

it.each([null, { code: "erro-interno" }])(
  "não vincula quando a leitura está vazia ou falha: %s",
  async (error) => {
    banco([], error);
    await expect(ativarConexaoSecundariaMimo(context, numero)).rejects.toThrow(
      "Conecte o WhatsApp",
    );
    expect(f.status).not.toHaveBeenCalled();
    expect(f.rpc).not.toHaveBeenCalled();
  },
);

it.each([
  { status: "disconnected", profileNumber: numero },
  { status: "connected", profileNumber: "5511888888888" },
])("não vincula sessão desconectada ou número diferente", async (status) => {
  f.status.mockResolvedValue(status);
  await expect(ativarConexaoSecundariaMimo(context, numero)).rejects.toThrow(
    "número conectado mudou",
  );
  expect(f.webhook).not.toHaveBeenCalled();
  expect(f.rpc).not.toHaveBeenCalled();
});

it("preserva a recusa do vínculo pelo RPC sem expor detalhes do banco", async () => {
  f.rpc.mockResolvedValue({ error: { message: "detalhe-interno" } });
  await expect(ativarConexaoSecundariaMimo(context, numero)).rejects.toThrow(
    "Não foi possível confirmar a linha própria",
  );
});
