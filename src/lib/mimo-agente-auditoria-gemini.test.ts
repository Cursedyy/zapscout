import { afterEach, describe, expect, it, vi } from "vitest";
import { chamarGemini } from "./gemini.server";
import { categoriaFalhaIaAuditoria, retryAfterAuditoria } from "./mimo-agente-auditoria";

// The 429 keeps the agent's message; the suggested wait rides along for the audit's back-off.
const resposta = (status: number, corpo: string, cabecalhos: Record<string, string> = {}) =>
  new Response(corpo, { status, headers: cabecalhos });

describe("chamarGemini: limite de uso", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const chamar = () => chamarGemini("sistema", [{ role: "user", content: "oi" }]);

  it("traz o Retry-After do cabeçalho", async () => {
    vi.stubEnv("GEMINI_API_KEY", "chave-sintetica");
    vi.stubGlobal("fetch", async () =>
      resposta(429, '{"error":{"message":"quota"}}', { "retry-after": "20" }),
    );
    const e = await chamar().catch((x) => x);
    expect(e.message).toBe("Limite de uso da API Gemini atingido.");
    expect(categoriaFalhaIaAuditoria(e)).toBe("limite_uso");
    expect(retryAfterAuditoria(e)).toBe(20);
  });

  it("traz o retryDelay do RetryInfo e aceita corpo ilegível", async () => {
    vi.stubEnv("GEMINI_API_KEY", "chave-sintetica");
    vi.stubGlobal("fetch", async () =>
      resposta(
        429,
        JSON.stringify({
          error: {
            message: "quota",
            details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "37.5s" }],
          },
        }),
      ),
    );
    expect(retryAfterAuditoria(await chamar().catch((x) => x))).toBe(38);
    vi.stubGlobal("fetch", async () => resposta(429, "<html>muitas requisições</html>"));
    const e = await chamar().catch((x) => x);
    expect(categoriaFalhaIaAuditoria(e)).toBe("limite_uso");
    expect(retryAfterAuditoria(e)).toBeNull();
  });
});
