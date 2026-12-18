import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { lerOfertas, resumirOfertas } from "./mimo-novos-produtos";

const limite = vi.hoisted(() => vi.fn());
vi.mock("./rate-limit.server", () => ({ checkRateLimit: limite }));
import { buscarOfertas } from "./mimo-novos-produtos.server";

const item = { title: "Pasta 1 kg", source: "Loja", extracted_price: 30 };
const rede = vi.fn();
const responder = (corpo: unknown, status = 200) =>
  rede.mockResolvedValueOnce(new Response(JSON.stringify(corpo), { status }));

beforeEach(() => {
  vi.stubEnv("SERPAPI_KEY", "segredo");
  vi.stubGlobal("fetch", rede);
  vi.spyOn(console, "error").mockImplementation(() => {});
  limite.mockResolvedValue(true);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rede.mockReset();
});

it("descarta oferta sem preço e link que não é https", () => {
  const ofertas = lerOfertas({
    shopping_results: [
      { ...item, product_link: "javascript:alert(1)", thumbnail: "http://x/y.png" },
      { ...item, extracted_price: undefined },
      null,
    ],
  });
  expect(ofertas).toEqual([
    {
      nome: "Pasta 1 kg",
      preco: 30,
      loja: "Loja",
      nota: null,
      avaliacoes: null,
      foto: null,
      link: null,
    },
  ]);
  expect(lerOfertas({})).toEqual([]);
});

it("resume menor, meio, maior e lojas mais frequentes", () => {
  const ofertas = lerOfertas({
    shopping_results: [
      { ...item, extracted_price: 100, source: "B" },
      { ...item, extracted_price: 9 },
      { ...item, extracted_price: 20 },
    ],
  });
  expect(resumirOfertas(ofertas)).toEqual({
    menor: 9,
    mediano: 20,
    maior: 100,
    lojas: [
      { nome: "Loja", quantidade: 2 },
      { nome: "B", quantidade: 1 },
    ],
  });
  expect(resumirOfertas([])).toBeNull();
});

it("busca no Google Shopping do Brasil com o produto codificado", async () => {
  responder({ shopping_results: [item] });
  expect(await buscarOfertas("café & mel", "u1")).toHaveLength(1);
  const url = new URL(rede.mock.calls[0][0]);
  expect(url.searchParams.get("q")).toBe("café & mel");
  expect(url.searchParams.get("gl")).toBe("br");
});

it("trata busca sem resultados como lista vazia", async () => {
  responder({ error: "Google hasn't returned any results for this query." });
  expect(await buscarOfertas("xyz", "u1")).toEqual([]);
});

it("não chama a SerpApi sem chave ou acima do limite", async () => {
  limite.mockResolvedValueOnce(false);
  await expect(buscarOfertas("pasta", "u1")).rejects.toThrow(/20 buscas/);
  vi.stubEnv("SERPAPI_KEY", "");
  await expect(buscarOfertas("pasta", "u1")).rejects.toThrow(/falta a chave/);
  expect(rede).not.toHaveBeenCalled();
});

it("explica chave recusada, crédito esgotado e falha de rede sem vazar a chave", async () => {
  responder({}, 401);
  await expect(buscarOfertas("pasta", "u1")).rejects.toThrow(/recusada/);
  responder({}, 429);
  await expect(buscarOfertas("pasta", "u1")).rejects.toThrow(/créditos/);
  rede.mockRejectedValueOnce(new Error("falha em ?api_key=segredo"));
  await expect(buscarOfertas("pasta", "u1")).rejects.toThrow(/Tente de novo/);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("segredo");
});
