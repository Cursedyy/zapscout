import { beforeEach, expect, it, vi } from "vitest";
import { listarComprovantesPedidosMimo } from "./mimo-comprovante-pix.functions";
import { pedidosComprovanteSchema } from "./mimo-comprovante-pix";

const f = vi.hoisted(() => ({ acesso: vi.fn(), visiveis: vi.fn(), listar: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("./mimo-leads.server", () => ({ exigirMimo: f.acesso }));
vi.mock("./mimo-pedido-db", () => ({
  tiraClient: () => ({
    from: (tabela: string) => ({
      select: () => ({
        eq: (_: string, empresaId: string) => ({
          in: (__: string, ids: string[]) => f.visiveis(tabela, empresaId, ids),
        }),
      }),
    }),
  }),
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { storage: { from: () => ({ list: f.listar }) } },
}));

const empresa = "10000000-0000-4000-8000-000000000001";
const usuario = "20000000-0000-4000-8000-000000000001";
const meu = "40000000-0000-4000-8000-000000000001";
const alheio = "40000000-0000-4000-8000-000000000002";
const arquivo = "30000000-0000-4000-8000-000000000001__comprovante-sintetico.pdf";
const chamar = listarComprovantesPedidosMimo as unknown as (a: {
  context: { supabase: unknown; userId: string };
  data: { pedidoIds: string[] };
}) => Promise<{ disponivel: boolean; porPedido: Record<string, { arquivo: string }[]> }>;
const executar = (pedidoIds: string[]) =>
  chamar({ context: { supabase: {}, userId: usuario }, data: { pedidoIds } });

beforeEach(() => {
  vi.resetAllMocks();
  f.acesso.mockResolvedValue({ empresaId: empresa, usuarioId: usuario, papel: "vendedor" });
  f.visiveis.mockResolvedValue({ data: [{ id: meu }], error: null });
  f.listar.mockResolvedValue({
    data: [
      { name: arquivo, created_at: "2026-11-21T12:00:00Z" },
      { name: ".emptyFolderPlaceholder", created_at: null },
    ],
    error: null,
  });
});

it("lista só os pedidos que o usuário enxerga, na pasta da própria empresa", async () => {
  const r = await executar([meu, alheio, meu]);
  expect(f.visiveis).toHaveBeenCalledWith("mimo_tira_pedidos_seguros", empresa, [meu, alheio]);
  expect(f.listar).toHaveBeenCalledTimes(1);
  expect(f.listar.mock.calls[0]?.[0]).toBe(`${empresa}/${meu}`);
  expect(r).toEqual({
    disponivel: true,
    porPedido: { [meu]: [{ arquivo, enviadoEm: "2026-11-21T12:00:00Z" }] },
  });
});

it("recusa marketing e líder de marketing antes de qualquer leitura", async () => {
  for (const papel of ["marketing", "lider_marketing"]) {
    f.acesso.mockResolvedValue({ empresaId: empresa, usuarioId: usuario, papel });
    await expect(executar([meu])).rejects.toThrow("Acesso negado.");
  }
  expect(f.visiveis).not.toHaveBeenCalled();
  expect(f.listar).not.toHaveBeenCalled();
});

it("sem o bucket, responde indisponível em vez de falhar", async () => {
  f.listar.mockResolvedValue({ data: null, error: { message: "Bucket not found" } });
  expect(await executar([meu])).toEqual({ disponivel: false, porPedido: {} });
});

it("falha de leitura não vira contagem zero", async () => {
  f.listar.mockResolvedValue({ data: null, error: { message: "timeout" } });
  await expect(executar([meu])).rejects.toThrow("Não foi possível carregar os comprovantes.");
  f.visiveis.mockResolvedValue({ data: null, error: { message: "rls" } });
  await expect(executar([meu])).rejects.toThrow("Não foi possível carregar os comprovantes.");
});

it("sem pedidos não consulta nada; o lote é limitado e só aceita UUID", async () => {
  expect(await executar([])).toEqual({ disponivel: true, porPedido: {} });
  expect(f.visiveis).not.toHaveBeenCalled();
  expect(pedidosComprovanteSchema.safeParse({ pedidoIds: ["../x"] }).success).toBe(false);
  expect(
    pedidosComprovanteSchema.safeParse({ pedidoIds: Array.from({ length: 51 }, () => meu) })
      .success,
  ).toBe(false);
});
