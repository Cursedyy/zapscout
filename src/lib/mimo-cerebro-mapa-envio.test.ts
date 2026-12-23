import { afterEach, beforeEach, expect, it, vi } from "vitest";

const banco = vi.hoisted(() => ({ gravado: vi.fn(), linhas: [{ empresa_id: "e" }] as object[] }));
vi.mock("@/lib/security-log.server", () => ({
  logSecurityEvent: vi.fn(),
  extractReqMeta: () => ({ ip: "1.1.1.1", user_agent: "cofre-mimo/1.0 (sincronizador)" }),
}));
vi.mock("@/lib/rate-limit.server", () => ({
  checkRateLimit: async () => true,
  getClientIp: () => "1.1.1.1",
  rateLimitResponse: vi.fn(),
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (tabela: string) => {
      const q: Record<string, unknown> = {
        eq: () => q,
        maybeSingle: async () => ({ data: { id: "e" }, error: null }),
        update: (dados: unknown) => {
          banco.gravado(tabela, dados);
          return {
            eq: () => ({ select: async () => ({ data: banco.linhas, error: null }) }),
          };
        },
      };
      q.select = () => q;
      return q;
    },
  },
}));
import { Route } from "@/routes/api/public/hooks/mimo-cerebro-mapa";

type Handlers = { POST: (o: { request: Request }) => Promise<Response> };
const { POST } = (Route.options as unknown as { server: { handlers: Handlers } }).server.handlers;
const mapa = {
  notas: [{ id: "Alergias", area: "3 Regras", texto: "t", blocos: [1] }],
  arestas: [],
};
const enviar = (segredo: string, corpo = JSON.stringify(mapa)) =>
  POST({
    request: new Request("https://x/api", {
      method: "POST",
      headers: { "x-cron-secret": segredo },
      body: corpo,
    }),
  });

beforeEach(() => {
  banco.gravado.mockReset();
  banco.linhas = [{ empresa_id: "e" }];
  vi.stubEnv("CRON_SECRET", "segredo-do-cron");
  vi.stubEnv("MIMO_CEREBRO_ENVIO_SECRET", "segredo-do-cofre");
});
afterEach(() => vi.unstubAllEnvs());

it("com o segredo do cofre, grava só o que o esquema aceita", async () => {
  const r = await enviar("segredo-do-cofre");
  expect([r.status, await r.json()]).toEqual([200, { notas: 1, ligacoes: 0 }]);
  const [tabela, dados] = banco.gravado.mock.calls[0];
  expect(tabela).toBe("mimo_cerebro_mapa");
  expect(dados.dados.notas).toEqual([
    { id: "Alergias", area: "3 Regras", pasta: false, texto: "t" },
  ]);
});

it("recusa segredo errado, o segredo do cron e o segredo não cadastrado", async () => {
  for (const s of ["", "errado", "segredo-do-cron"]) expect((await enviar(s)).status).toBe(401);
  vi.stubEnv("MIMO_CEREBRO_ENVIO_SECRET", "");
  expect((await enviar("segredo-do-cron")).status).toBe(500);
  expect(banco.gravado).not.toHaveBeenCalled();
});

it("recusa arquivo que não é o mapa e pede o primeiro envio pela tela", async () => {
  expect((await enviar("segredo-do-cofre", "{")).status).toBe(400);
  expect((await enviar("segredo-do-cofre", '{"notas":[]}')).status).toBe(400);
  expect(banco.gravado).not.toHaveBeenCalled();
  banco.linhas = [];
  expect((await enviar("segredo-do-cofre")).status).toBe(409);
});
