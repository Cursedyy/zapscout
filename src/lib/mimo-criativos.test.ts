import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { criativoSchema, problemasDoCriativo, TITULOS_JA_USADOS } from "./mimo-criativos";
import type { Criativo } from "./mimo-criativos-catalogo";

const chamarClaude = vi.fn();
vi.mock("./claude.server", async (original) => ({
  ...(await original<typeof import("./claude.server")>()),
  chamarClaude: (...a: unknown[]) => chamarClaude(...a),
}));
import {
  gerarCenario,
  gerarCriativos,
  lerCriativos,
  promptCriativos,
} from "./mimo-criativos.server";

const revenda: Criativo = {
  publico: "revenda",
  cena: "mascote",
  cor: "lousa",
  tag: "Lojistas e empórios",
  titulo: ["Recreio", "na loja"],
  subtitulo: "Leve os lanches da MiMo para a sua loja.",
  cta: "Quero revender",
  produtos: ["panqueca-beterraba", "geleia-morango"],
  rotulos: [],
  mes: "",
  preco: null,
  cenario: "",
  anuncio: { titulo: "MiMo na sua loja", texto: "Sua loja está pronta?", mensagem: "Olá!" },
};
const kit: Criativo = {
  ...revenda,
  publico: "consumidor",
  cena: "kit",
  tag: "",
  rotulos: ["Ganhe a lancheira MiMo!", "24% OFF"],
  preco: { de: "169,90", por: "129,90" },
  produtos: ["lancheira", "geleia-morango"],
};
const pedidoKit = "Kit de férias para famílias, 24% OFF, de R$ 169,90 por R$ 129,90";
const resposta = (...c: unknown[]) => JSON.stringify({ criativos: c });

describe("regras do criativo", () => {
  it("aceita as artes dentro das regras", () => {
    expect(criativoSchema.safeParse(revenda).success).toBe(true);
    expect(problemasDoCriativo(revenda, "volta às aulas")).toEqual([]);
    expect(problemasDoCriativo(kit, pedidoKit)).toEqual([]);
  });

  it("nunca deixa preço, desconto ou percentual em arte de revenda, mesmo com o valor no pedido", () => {
    for (const subtitulo of [
      "A partir de R$ 129,90",
      "24% na primeira compra",
      "Com desconto de janeiro",
    ])
      expect(problemasDoCriativo({ ...revenda, subtitulo }, pedidoKit)).toHaveLength(1);
    expect(problemasDoCriativo({ ...revenda, preco: kit.preco }, pedidoKit)).not.toEqual([]);
  });

  it("no consumidor só aceita os valores escritos no pedido", () => {
    expect(problemasDoCriativo(kit, "Kit de férias para famílias")).not.toEqual([]);
    expect(problemasDoCriativo({ ...kit, preco: { de: "", por: "119,90" } }, pedidoKit)).toEqual([
      "o valor 119,90 não está no pedido",
    ]);
    expect(
      problemasDoCriativo({ ...kit, preco: { de: "", por: "129,00" } }, "kit 24% por R$ 129"),
    ).toEqual([]);
  });

  it("barra alegação de saúde e 'sem açúcar', mas aceita 'sem adição de açúcares'", () => {
    const com = (subtitulo: string) => problemasDoCriativo({ ...revenda, subtitulo }, "geleias");
    expect(com("Geleias sem açúcar")).toHaveLength(1);
    expect(com("Lanche saudável")).toHaveLength(1);
    expect(com("Livre de alergênicos")).toHaveLength(1);
    expect(com("Geleias sem adição de açúcares")).toEqual([]);
  });

  it("não deixa replicar uma arte que já existe, nem mudando acento, caixa ou quebra de linha", () => {
    const com = (...titulo: [string, string]) =>
      problemasDoCriativo({ ...revenda, titulo }, "volta às aulas");
    expect(com("Volta", "às aulas")).toHaveLength(1);
    expect(com("VOLTA AS", "AULAS!")).toHaveLength(1);
    expect(com("Volta às aulas", "com a MiMo")).not.toContain(com("Volta", "às aulas")[0]);
    for (const t of TITULOS_JA_USADOS) expect(promptCriativos()).toContain(t);
  });

  it("confere o que cada cena precisa", () => {
    expect(problemasDoCriativo({ ...revenda, cena: "agenda" }, "x")).toHaveLength(1);
    expect(
      problemasDoCriativo({ ...revenda, cena: "rota", rotulos: ["Empório"] }, "x"),
    ).toHaveLength(1);
    expect(
      problemasDoCriativo({ ...revenda, cena: "linhas", produtos: ["geleia-uva"] }, "x"),
    ).toHaveLength(1);
  });
});

describe("geração", () => {
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "teste");
    chamarClaude.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("separa as opções boas das que furam regra", () => {
    const r = lerCriativos(
      resposta(revenda, { ...revenda, cta: "Quero revender agora mesmo já" }),
      "x",
    );
    expect(r.bons).toHaveLength(1);
    expect(r.erros[0]).toContain("opção 2: cta");
    expect(lerCriativos("desculpe", "x").bons).toEqual([]);
  });

  it("devolve à IA só o que falhou e junta com o que já servia", async () => {
    chamarClaude
      .mockResolvedValueOnce(resposta(revenda, revenda, { ...revenda, subtitulo: "Só R$ 10" }))
      .mockResolvedValueOnce(resposta(revenda));
    expect(await gerarCriativos({ pedido: "volta às aulas" })).toHaveLength(3);
    const correcao = chamarClaude.mock.calls[1][1].at(-1).content;
    expect(correcao).toContain("devolva 1 opção");
    expect(correcao).toContain("opção 3");
  });

  it("mantém o que serviu se a correção falhar e avisa quando nada serve", async () => {
    chamarClaude
      .mockResolvedValueOnce(resposta(revenda, {}))
      .mockRejectedValueOnce(new Error("fora"));
    expect(await gerarCriativos({ pedido: "volta às aulas" })).toHaveLength(1);
    chamarClaude.mockResolvedValue(resposta({}));
    await expect(gerarCriativos({ pedido: "volta às aulas" })).rejects.toThrow(
      "A IA não conseguiu",
    );
  });

  it("no ajuste, os valores que já estavam na arte continuam valendo", async () => {
    chamarClaude.mockResolvedValueOnce(resposta(kit));
    expect(await gerarCriativos({ pedido: "fundo azul", base: kit })).toEqual([kit]);
  });

  it("troca de modelo de imagem quando o primeiro não responde", async () => {
    vi.stubEnv("GEMINI_API_KEY", "teste");
    const imagem = {
      candidates: [
        { content: { parts: [{ inlineData: { mimeType: "image/png", data: "QUJD" } }] } },
      ],
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => imagem });
    vi.stubGlobal("fetch", fetch);
    expect(await gerarCenario("a sunny kitchen")).toBe("data:image/png;base64,QUJD");
    expect(fetch).toHaveBeenCalledTimes(2);
    fetch.mockResolvedValue({ ok: false, status: 429 });
    await expect(gerarCenario("a sunny kitchen")).rejects.toThrow("cenario_indisponivel");
  });
});
