import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONSULTAS_MIMUS,
  consultasDoPapel,
  MAXIMO_TEXTO_CONSULTA,
  textoDaConsulta,
  type ConsultaMimus,
} from "./mimus-consultas.server";
import { chamarClaudeComConsultas, MIMUS_RODADAS_CONSULTA } from "./mimus.server";

const criar = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    static APIError = class extends Error {};
    messages = { create: criar };
  },
}));

const entregas = vi.hoisted(() => vi.fn());
vi.mock("./mimo-rastreamento.functions", () => ({ listarRastreamentoMimo: entregas }));

const nomes = (papel: Parameters<typeof consultasDoPapel>[0]) =>
  consultasDoPapel(papel).map((c) => c.nome);
const uso = (name: string, input = {}) => ({
  stop_reason: "tool_use",
  content: [{ type: "tool_use", id: "u1", name, input }],
});
const fala = (text: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });
const conversa = [{ role: "user" as const, content: "Quem deve?" }];

describe("consultas ao vivo do Mimus", () => {
  beforeEach(() => {
    criar.mockReset();
    vi.stubEnv("ANTHROPIC_API_KEY", "chave-sintetica");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("oferece só o que o cargo já abre no painel", () => {
    expect(nomes("gestor")).toEqual(expect.arrayContaining(["inadimplencia", "dre", "estoque"]));
    expect(nomes("vendedor")).toEqual(expect.arrayContaining(["pedidos", "leads"]));
    for (const proibida of ["inadimplencia", "dre", "estoque", "vendas_diarias", "equipe"])
      expect(nomes("vendedor")).not.toContain(proibida);
    for (const proibida of ["leads", "mensagens_lead", "pedidos", "inadimplencia"])
      expect(nomes("marketing")).not.toContain(proibida);
    expect(new Set(CONSULTAS_MIMUS.map((c) => c.nome)).size).toBe(CONSULTAS_MIMUS.length);
  });

  it("entrega dinheiro e percentuais prontos e avisa quando corta a lista", () => {
    const texto = textoDaConsulta(
      { quantidade: 2, valor: 123456, comissaoBps: 250, itens: [{ valor: 100 }] },
      ["valor"],
    ).replace(/\u00a0/g, " ");
    expect(JSON.parse(texto)).toEqual({
      quantidade: 2,
      valor: "R$ 1.234,56",
      comissaoBps: "2.5%",
      itens: [{ valor: "R$ 1,00" }],
    });
    const longa = textoDaConsulta(Array.from({ length: 5000 }, () => ({ nome: "x".repeat(300) })));
    expect(longa.length).toBeLessThanOrEqual(MAXIMO_TEXTO_CONSULTA);
    expect(longa).toContain("de 5000");
  });

  it("entregas saem como na tela de rastreamento, que não traz o documento do pedido", async () => {
    const entrega = { numero: 12, cliente: "Loja Teste", status: "enviado", transportadora: "Correios" };
    entregas.mockResolvedValueOnce({ total: 1, itens: [entrega] });
    const consulta = CONSULTAS_MIMUS.find((c) => c.nome === "entregas")!;
    await expect(consulta.executar({})).resolves.toEqual({ quantidade: 1, entregas: [entrega] });
  });

  it("roda a consulta pedida e responde com o resultado", async () => {
    const executar = vi.fn(async () => ({ valor: 5000 }));
    const consulta: ConsultaMimus = {
      nome: "inadimplencia",
      descricao: "",
      rota: "/mimo",
      centavos: ["valor"],
      executar,
    };
    criar
      .mockResolvedValueOnce(uso("inadimplencia", { inicio: "2026-12-01" }))
      .mockResolvedValueOnce(fala("R$ 50,00."));
    await expect(chamarClaudeComConsultas("s", conversa, [consulta])).resolves.toBe("R$ 50,00.");
    expect(executar).toHaveBeenCalledWith({ inicio: "2026-12-01" });
    const resultado = criar.mock.calls[1][0].messages.at(-1).content[0];
    expect(resultado).toMatchObject({ tool_use_id: "u1", is_error: false });
    expect(resultado.content).toContain("50,00");
  });

  it("recusa consulta fora do cargo e conta a falha à IA sem derrubar a resposta", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const negada: ConsultaMimus = {
      nome: "leads",
      descricao: "",
      rota: "/mimo",
      executar: async () => {
        throw new Error("Acesso negado.");
      },
    };
    criar
      .mockResolvedValueOnce(uso("dre"))
      .mockResolvedValueOnce(uso("leads"))
      .mockResolvedValueOnce(fala("Não consegui."));
    await expect(chamarClaudeComConsultas("s", conversa, [negada])).resolves.toBe("Não consegui.");
    const resultados = criar.mock.calls[2][0].messages.flatMap((m: { content: unknown }) =>
      Array.isArray(m.content) ? m.content.filter((b) => b.type === "tool_result") : [],
    );
    expect(resultados.map((r: { content: string }) => r.content)).toEqual([
      "Consulta indisponível para este cargo.",
      "Acesso negado.",
    ]);
  });

  it("obriga a responder depois do limite de rodadas", async () => {
    criar.mockImplementation(async ({ tool_choice }) =>
      tool_choice.type === "none" ? fala("Pronto.") : uso("nenhuma"),
    );
    await expect(chamarClaudeComConsultas("s", conversa, [])).resolves.toBe("Pronto.");
    expect(criar).toHaveBeenCalledTimes(MIMUS_RODADAS_CONSULTA + 1);
  });
});
