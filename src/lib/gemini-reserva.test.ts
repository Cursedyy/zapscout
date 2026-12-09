import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chamarGemini, geminiSobrecarregado, geminiTrocaModelo } from "./gemini.server";

const ok = (texto: string) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: texto }] } }] }), {
    status: 200,
  });
const falha = (status: number, corpo = JSON.stringify({ error: { message: "high demand" } })) =>
  new Response(corpo, { status });
const modeloDaUrl = (url: unknown) => String(url).match(/models\/([^:]+):/)?.[1];

describe("Gemini com modelo de reserva", () => {
  beforeEach(() => {
    vi.stubEnv("GEMINI_API_KEY", "chave-ficticia");
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("usa a reserva quando o modelo padrão está sobrecarregado (503)", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(falha(503)).mockResolvedValueOnce(ok("oi"));
    vi.stubGlobal("fetch", fetch);
    await expect(chamarGemini("sis", [{ role: "user", content: "olá" }])).resolves.toBe("oi");
    expect(fetch.mock.calls.map((c) => modeloDaUrl(c[0]))).toEqual([
      "gemini-3.6-flash",
      "gemini-3.1-flash-lite",
    ]);
  });

  it("também troca de modelo com 503 sem JSON", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(falha(503, "<html>indisponível</html>"))
      .mockResolvedValueOnce(ok("oi"));
    vi.stubGlobal("fetch", fetch);
    await expect(chamarGemini("sis", [{ role: "user", content: "olá" }])).resolves.toBe("oi");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("mantém o erro original se a reserva também falhar", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(falha(503)));
    await expect(chamarGemini("sis", [{ role: "user", content: "olá" }])).rejects.toThrow(
      "Erro na API Gemini (503)",
    );
  });

  it("troca de modelo em limite de uso (429): cada modelo tem sua cota", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(falha(429)).mockResolvedValueOnce(ok("oi"));
    vi.stubGlobal("fetch", fetch);
    await expect(chamarGemini("sis", [{ role: "user", content: "olá" }])).resolves.toBe("oi");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("com 429 nos dois modelos, devolve o 429 com a espera sugerida", async () => {
    const corpo = JSON.stringify({ error: { message: "quota", details: [{ retryDelay: "40s" }] } });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => falha(429, corpo)),
    );
    await expect(chamarGemini("sis", [{ role: "user", content: "olá" }])).rejects.toMatchObject({
      status: 429,
      retryAfterS: 40,
    });
  });

  it("troca de modelo quando o padrão demora e o padrão usa só parte do tempo", async () => {
    const tempos: number[] = [];
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "TimeoutError" }))
      .mockResolvedValueOnce(ok("oi"));
    vi.stubGlobal("fetch", fetch);
    await expect(
      chamarGemini("sis", [{ role: "user", content: "olá" }], undefined, { timeoutMs: 10000 }),
    ).resolves.toBe("oi");
    for (const c of timeout.mock.calls) tempos.push(c[0]);
    expect(tempos[0]).toBe(6000);
    expect(tempos[1]).toBeGreaterThan(9000);
  });

  it("não troca de modelo com chave recusada", async () => {
    const fetch403 = vi.fn().mockResolvedValue(falha(403));
    vi.stubGlobal("fetch", fetch403);
    await expect(chamarGemini("sis", [{ role: "user", content: "olá" }])).rejects.toThrow(
      "recusada",
    );
    expect(fetch403).toHaveBeenCalledTimes(1);
  });

  it("quem escolhe um modelo próprio não recebe reserva", async () => {
    const fetch = vi.fn().mockResolvedValue(falha(503));
    vi.stubGlobal("fetch", fetch);
    await expect(
      chamarGemini("sis", [{ role: "user", content: "olá" }], "gemini-3.1-flash-lite"),
    ).rejects.toThrow("503");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("classifica só 500, 502, 503 e 504 como sobrecarga", () => {
    for (const s of [500, 502, 503, 504]) expect(geminiSobrecarregado({ status: s })).toBe(true);
    for (const s of [400, 401, 403, 404, 429])
      expect(geminiSobrecarregado({ status: s })).toBe(false);
    expect(geminiSobrecarregado(new Error("x"))).toBe(false);
  });

  it("troca de modelo em 5xx, 429 e tempo esgotado; não em 4xx", () => {
    for (const s of [429, 500, 503]) expect(geminiTrocaModelo({ status: s })).toBe(true);
    for (const s of [400, 401, 403, 404]) expect(geminiTrocaModelo({ status: s })).toBe(false);
    expect(geminiTrocaModelo(Object.assign(new Error("t"), { name: "TimeoutError" }))).toBe(true);
    expect(geminiTrocaModelo(new Error("A API Gemini não retornou texto."))).toBe(false);
  });
});
