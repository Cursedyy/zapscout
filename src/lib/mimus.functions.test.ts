import { describe, expect, it, vi } from "vitest";

type Handler = (args: {
  context: {
    supabase: ReturnType<typeof supabase>;
    userId: string;
    claims: { email: string };
  };
  data: {
    rota: string;
    pergunta: string;
    historico: Array<{ role: "user" | "assistant"; content: string }>;
  };
}) => Promise<unknown>;
let handler: Handler;
const middlewares: unknown[] = [];

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: (valor: unknown[]) => {
        middlewares.push(...valor);
        return builder;
      },
      inputValidator: () => builder,
      handler: (valor: Handler) => {
        handler = valor;
        return valor;
      },
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: "auth" }));
vi.mock("@/lib/mimo-acesso.server", () => ({ consultarAcessoMimo: vi.fn() }));
const mapaSalvo = vi.hoisted(() => ({ dados: null as unknown }));
vi.mock("@/integrations/supabase/client.server", () => {
  const consulta = {
    select: () => consulta,
    eq: () => consulta,
    maybeSingle: async () => ({ data: { dados: mapaSalvo.dados }, error: null }),
  };
  return { supabaseAdmin: { from: () => consulta } };
});
vi.mock("@/lib/mimus-consultas.server", () => ({
  consultasDoPapel: (papel: string) => [`consulta de ${papel}`],
}));
vi.mock("@/lib/mimus.server", () => ({
  classificarErroMimus: vi.fn(() => "falha_transitoria_provedor"),
  consumirLimiteMimus: vi.fn(),
  responderMimus: vi.fn(),
}));

const acesso = await import("@/lib/mimo-acesso.server");
const servidor = await import("@/lib/mimus.server");
await import("./mimus.functions");

function supabase(config: unknown = null, error: unknown = null) {
  const consulta = {
    select: () => consulta,
    eq: () => consulta,
    order: () => consulta,
    limit: () => consulta,
    maybeSingle: async () => ({ data: config ? { config } : null, error }),
  };
  return { from: () => consulta };
}

describe("endpoint do Mimus", () => {
  const contexto = { supabase: supabase(), userId: "u1", claims: { email: "pessoa@exemplo.test" } };

  it("exige middleware de autenticação e recusa quem não tem papel na empresa", async () => {
    expect(middlewares).toContain("auth");
    vi.mocked(acesso.consultarAcessoMimo).mockResolvedValue({ autorizado: false } as never);
    await expect(
      handler({ context: contexto, data: { rota: "/mimo", pergunta: "Ajuda", historico: [] } }),
    ).rejects.toThrow("mimus_acesso_negado");
  });

  it("aplica limite e devolve resposta da IA simulada", async () => {
    vi.mocked(acesso.consultarAcessoMimo).mockResolvedValue({
      autorizado: true,
      papel: "vendedor",
      cargo: "Vendedor",
    } as never);
    vi.mocked(servidor.responderMimus).mockResolvedValue("Claro!");
    await expect(
      handler({ context: contexto, data: { rota: "/mimo", pergunta: "Ajuda", historico: [] } }),
    ).resolves.toEqual({ resposta: "Claro!" });
    expect(servidor.consumirLimiteMimus).toHaveBeenCalledWith("u1");
    expect(servidor.responderMimus).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ papel: "vendedor", cargo: "Vendedor" }),
      "",
      "",
      ["consulta de vendedor"],
    );
  });

  it("entrega o cérebro conforme o cargo de quem pergunta", async () => {
    mapaSalvo.dados = {
      notas: [
        { id: "Regra", area: "3 Regras", texto: "vale para todos" },
        { id: "Decisão", area: "7 Decisões", texto: "só gestão" },
      ],
      arestas: [],
    };
    vi.mocked(servidor.responderMimus).mockResolvedValue("Claro!");
    const perguntar = async (papel: string) => {
      vi.mocked(acesso.consultarAcessoMimo).mockResolvedValue({ autorizado: true, papel } as never);
      await handler({
        context: { ...contexto, supabase: supabase({}) },
        data: { rota: "/mimo", pergunta: "Ajuda", historico: [] },
      });
      return vi.mocked(servidor.responderMimus).mock.lastCall![3];
    };
    expect(await perguntar("vendedor")).toBe("## Regras: Regra\nvale para todos");
    expect(await perguntar("gestor")).toContain("só gestão");
  });

  it("esconde o erro interno da IA", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(acesso.consultarAcessoMimo).mockResolvedValue({
      autorizado: true,
      papel: "vendedor",
      cargo: "Vendedor",
    } as never);
    vi.mocked(servidor.responderMimus).mockRejectedValue(new Error("segredo do provedor"));
    await expect(
      handler({ context: contexto, data: { rota: "/mimo", pergunta: "Ajuda", historico: [] } }),
    ).rejects.toThrow("mimus_indisponivel");
    expect(log).toHaveBeenCalledWith("[Mimus] resposta_falhou", {
      categoria: "falha_transitoria_provedor",
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("segredo do provedor");
    log.mockRestore();
  });
});
