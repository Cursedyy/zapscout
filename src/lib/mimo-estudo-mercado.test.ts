import { beforeEach, expect, it, vi } from "vitest";
import { montarEstudo } from "./mimo-estudo-mercado";

const { criar, limite } = vi.hoisted(() => ({ criar: vi.fn(), limite: vi.fn() }));
vi.mock("./rate-limit.server", () => ({ checkRateLimit: limite }));
vi.mock("@anthropic-ai/sdk", async (original) => {
  const { default: Real } = await original<typeof import("@anthropic-ai/sdk")>();
  return {
    default: class extends Real {
      messages = { create: criar } as never;
    },
  };
});
import { estudarMercado } from "./mimo-estudo-mercado.server";

const fonte = (url: string) => ({ type: "web_search_result_location", url, title: "Giro News" });
const busca = { type: "web_search_tool_result", content: [] };
const texto = (text: string, ...urls: string[]) => ({
  type: "text",
  text,
  citations: urls.map(fonte),
});

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "segredo");
  vi.spyOn(console, "error").mockImplementation(() => {});
  criar.mockReset();
  limite.mockReset().mockResolvedValue(true);
});

it("liga cada trecho à fonte e ignora o texto antes da última busca", () => {
  const estudo = montarEstudo([
    texto("Vou pesquisar."),
    busca,
    texto("## Resumo\n- Cresceu "),
    texto("5,7%", "https://a.com/1", "https://a.com/1"),
    texto(" no ano.\n- Outro dado", "javascript:alert(1)"),
  ]);
  expect(estudo.fontes).toEqual([{ titulo: "Giro News", url: "https://a.com/1" }]);
  expect(estudo.linhas).toEqual([
    { tipo: "titulo", partes: [{ texto: "Resumo", fontes: [] }], semFonte: false },
    {
      tipo: "item",
      partes: [
        { texto: "Cresceu ", fontes: [] },
        { texto: "5,7%", fontes: [1] },
        { texto: " no ano.", fontes: [] },
      ],
      semFonte: false,
    },
    { tipo: "item", partes: [{ texto: "Outro dado", fontes: [] }], semFonte: false },
  ]);
});

it("marca número de mercado sem fonte", () => {
  const { linhas } = montarEstudo([busca, texto("- Movimenta R$ 10 milhões")]);
  expect(linhas[0].semFonte).toBe(true);
});

it("continua o estudo quando a busca pausa", async () => {
  criar
    .mockResolvedValueOnce({ stop_reason: "pause_turn", content: [busca] })
    .mockResolvedValueOnce({
      stop_reason: "end_turn",
      content: [texto("## Resumo", "https://a.com")],
    });
  expect((await estudarMercado("granola", "u1")).fontes).toHaveLength(1);
  expect(criar.mock.calls[1][0].messages.at(-1)).toEqual({ role: "assistant", content: [busca] });
});

it("não mostra estudo sem fonte nem cortado", async () => {
  criar.mockResolvedValueOnce({ stop_reason: "end_turn", content: [texto("Cresce 10%")] });
  await expect(estudarMercado("granola", "u1")).rejects.toThrow(/dados públicos com fonte/);
  criar.mockResolvedValueOnce({
    stop_reason: "max_tokens",
    content: [texto("a", "https://a.com")],
  });
  await expect(estudarMercado("granola", "u1")).rejects.toThrow(/montar o estudo/);
});

it("não chama a IA sem chave ou acima do limite", async () => {
  limite.mockResolvedValueOnce(false);
  await expect(estudarMercado("granola", "u1")).rejects.toThrow(/10 estudos/);
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  await expect(estudarMercado("granola", "u1")).rejects.toThrow(/falta a chave/);
  expect(criar).not.toHaveBeenCalled();
});

it("mantém as seções escritas antes de uma busca no meio do estudo", () => {
  const { linhas } = montarEstudo([
    busca,
    texto("Pronto, segue.\n## Resumo\n- Primeiro"),
    busca,
    texto("\n- Segundo"),
  ]);
  expect(linhas.map((l) => l.partes[0].texto)).toEqual(["Resumo", "Primeiro", "Segundo"]);
});

it("avisa número solto ao lado de trecho com fonte e ignora link inválido", () => {
  const { linhas, fontes } = montarEstudo([
    busca,
    texto("- Cresceu 5%", "https://a.com"),
    texto(" e vende 1,2 bi", "http://"),
  ]);
  expect(linhas[0].semFonte).toBe(true);
  expect(fontes).toHaveLength(1);
});
