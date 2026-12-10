import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MensagemGemini } from "./gemini.server";

const create = vi.hoisted(() => vi.fn());
const opcoesCliente = vi.hoisted(() => vi.fn());
const gemini = vi.hoisted(() => vi.fn());

// Only the HTTP surface is replaced: the SDK's real error classes stay in use.
vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const real = await importOriginal<typeof import("@anthropic-ai/sdk")>();
  class AnthropicFalsa extends real.default {
    constructor(opcoes: ConstructorParameters<typeof real.default>[0]) {
      super(opcoes);
      opcoesCliente(opcoes);
      this.messages = { create } as unknown as typeof this.messages;
    }
  }
  return { ...real, default: AnthropicFalsa };
});
vi.mock("./gemini.server", () => ({ chamarGemini: gemini }));

import Anthropic from "@anthropic-ai/sdk";
import { chamarClaude, ErroClaude, INICIO_CONVERSA_CLAUDE, mensagensClaude, SEM_RESPOSTA_CLAUDE } from "./claude.server";
import {
  chamarModeloAgente,
  gerarRespostaAgente,
  novoDiagnosticoModeloAgente,
  SCHEMA_RESPOSTA_AGENTE,
  TEMPO_MODELO_AGENTE_MS,
} from "./mimo-agente-modelo.server";
import { configInicialAgente, resultadoAgenteSchema } from "./mimo-agente";

const respostaTexto = (texto: string, extra: Partial<Anthropic.Message> = {}) => ({
  id: "msg_sintetica",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  content: [{ type: "text", text: texto }],
  stop_reason: "end_turn",
  stop_details: null,
  usage: { input_tokens: 1, output_tokens: 1 },
  ...extra,
});
const erroApi = (status: number) => Anthropic.APIError.generate(status, { type: "error" }, "corpo privado", new Headers());
const conversa: MensagemGemini[] = [{ role: "user", content: "Quero conhecer a marca." }];
const aprovado = JSON.stringify({
  resposta: "Claro! Você já tem uma loja ou está começando agora?",
  dados: {},
  encaminhar: false,
  motivo: "",
  situacao: "indefinido",
});

beforeEach(() => {
  create.mockReset();
  opcoesCliente.mockReset();
  gemini.mockReset();
  vi.stubEnv("ANTHROPIC_API_KEY", "chave-sintetica");
  vi.stubEnv("GEMINI_API_KEY", "chave-gemini-sintetica");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("converte imagens data URL em blocos base64 e garante que a conversa abre e fecha com a cliente", () => {
  const convertidas = mensagensClaude([
    { role: "assistant", content: "Oi! Conheça a nova linha MiMo." },
    { role: "user", content: "" },
    {
      role: "user",
      content: [
        { type: "text", text: "É esse?" },
        { type: "image_url", image_url: { url: "data:image/jpg;base64,AAAA" } },
      ],
    },
    { role: "assistant", content: "Pode me contar mais?" },
  ]);
  expect(convertidas).toEqual([
    { role: "user", content: INICIO_CONVERSA_CLAUDE },
    { role: "assistant", content: "Oi! Conheça a nova linha MiMo." },
    {
      role: "user",
      content: [
        { type: "text", text: "É esse?" },
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" } },
      ],
    },
    { role: "assistant", content: "Pode me contar mais?" },
    { role: "user", content: SEM_RESPOSTA_CLAUDE },
  ]);
  expect(() =>
    mensagensClaude([{ role: "user", content: [{ type: "image_url", image_url: { url: "data:image/heic;base64,AA" } }] }]),
  ).toThrow("A imagem da conversa está em formato inválido.");
  expect(() => mensagensClaude([{ role: "user", content: " " }])).toThrow(ErroClaude);
});

it("envia o Haiku 5.5 com cache do prompt, esforço baixo e sem amostragem, prefill ou orçamento de pensamento", async () => {
  create.mockResolvedValue(respostaTexto("ok"));
  await chamarClaude("prompt grande", conversa, undefined, { schema: SCHEMA_RESPOSTA_AGENTE });
  expect(opcoesCliente).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "chave-sintetica", timeout: 45000, maxRetries: 1 }));
  const corpo = create.mock.calls[0][0];
  expect(corpo).toEqual({
    model: "claude-haiku-5-5",
    max_tokens: 4000,
    system: [{ type: "text", text: "prompt grande", cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: "Quero conhecer a marca." }],
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA_RESPOSTA_AGENTE } },
  });
  for (const proibido of ["temperature", "top_p", "top_k", "thinking"]) expect(corpo).not.toHaveProperty(proibido);
  expect(corpo.messages.at(-1).role).toBe("user");
});

it("lê só os blocos de texto, ignorando o pensamento que vem antes", async () => {
  create.mockResolvedValue(
    respostaTexto("", {
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "text", text: '{"resposta":' },
        { type: "text", text: '"oi"}' },
      ] as Anthropic.ContentBlock[],
    }),
  );
  await expect(chamarClaude("p", conversa)).resolves.toBe('{"resposta":"oi"}');
});

it("trata recusa e limite de tokens sem texto como erro", async () => {
  create.mockResolvedValueOnce(respostaTexto("", { content: [], stop_reason: "refusal" }));
  await expect(chamarClaude("p", conversa)).rejects.toThrow(/^A IA recusou a mensagem\.$/);
  create.mockResolvedValueOnce(
    respostaTexto("", { content: [{ type: "thinking", thinking: "", signature: "s" }] as Anthropic.ContentBlock[], stop_reason: "max_tokens" }),
  );
  await expect(chamarClaude("p", conversa)).rejects.toMatchObject({ categoria: "resposta" });
});

it("mapeia os erros tipados do SDK em mensagens curtas, sem o corpo do provedor", async () => {
  const casos: Array<[unknown, string, string]> = [
    [erroApi(429), "limite", "Limite de uso da API Claude atingido."],
    [erroApi(401), "chave", "A chave da API Claude foi recusada."],
    [erroApi(403), "chave", "A chave da API Claude foi recusada."],
    [erroApi(529), "sobrecarga", "API Claude sobrecarregada."],
    [erroApi(500), "servidor", "API Claude sobrecarregada."],
    [new Anthropic.APIConnectionTimeoutError(), "tempo", "Tempo esgotado na API Claude."],
    [erroApi(400), "requisicao", "A API Claude recusou a requisição (400)."],
  ];
  for (const [erro, categoria, mensagem] of casos) {
    create.mockRejectedValueOnce(erro);
    const falha = await chamarClaude("p", conversa).catch((e: unknown) => e);
    expect(falha).toBeInstanceOf(ErroClaude);
    expect(falha).toMatchObject({ categoria, message: mensagem });
    expect((falha as Error).message).not.toContain("corpo privado");
  }
  expect(erroApi(429)).toBeInstanceOf(Anthropic.RateLimitError);
});

it("exige a chave da Anthropic no servidor", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  await expect(chamarClaude("p", conversa)).rejects.toThrow("ANTHROPIC_API_KEY não configurada no servidor.");
  expect(create).not.toHaveBeenCalled();
});

it("usa o Claude com a chave e continua no Gemini sem ela", async () => {
  create.mockResolvedValue(respostaTexto(aprovado));
  await expect(chamarModeloAgente("p", conversa)).resolves.toEqual({ texto: aprovado, provedor: "claude" });
  expect(gemini).not.toHaveBeenCalled();

  vi.stubEnv("ANTHROPIC_API_KEY", "");
  gemini.mockResolvedValue(aprovado);
  await expect(chamarModeloAgente("p", conversa)).resolves.toEqual({ texto: aprovado, provedor: "gemini" });
  expect(create).toHaveBeenCalledTimes(1);
  expect(gemini).toHaveBeenCalledWith("p", conversa, undefined, { timeoutMs: undefined });
});

it("recorre ao Gemini uma vez em falha transitória e registra só provedor e categoria", async () => {
  const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
  create.mockRejectedValue(erroApi(429));
  gemini.mockResolvedValue(aprovado);
  await expect(chamarModeloAgente("prompt privado", conversa)).resolves.toEqual({ texto: aprovado, provedor: "gemini" });
  expect(create).toHaveBeenCalledTimes(1);
  expect(gemini).toHaveBeenCalledTimes(1);
  expect(aviso).toHaveBeenCalledWith(expect.any(String), { provedor: "claude", categoria: "limite", status: 429, fallback: "gemini" });
  expect(JSON.stringify(aviso.mock.calls)).not.toMatch(/privado|conhecer a marca/);
});

const erro400 = (mensagem: string) =>
  Anthropic.APIError.generate(400, { type: "error", error: { type: "invalid_request_error", message: mensagem } }, undefined, new Headers());

it("depois de um 400 com schema tenta o Claude uma vez sem saída estruturada", async () => {
  const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
  create.mockRejectedValueOnce(erro400("output_config.format.schema: unsupported keyword " + "x".repeat(300)));
  create.mockResolvedValueOnce(respostaTexto(aprovado));
  await expect(chamarModeloAgente("prompt privado", conversa)).resolves.toEqual({ texto: aprovado, provedor: "claude" });
  expect(create).toHaveBeenCalledTimes(2);
  expect(create.mock.calls[0][0].output_config).toEqual({ effort: "low", format: { type: "json_schema", schema: SCHEMA_RESPOSTA_AGENTE } });
  expect(create.mock.calls[1][0].output_config).toEqual({ effort: "low" });
  expect(gemini).not.toHaveBeenCalled();
  const registro = aviso.mock.calls[0][1] as { categoria: string; status: number; detalhe: string };
  expect(registro).toMatchObject({ provedor: "claude", categoria: "requisicao", status: 400 });
  expect(registro.detalhe.startsWith("output_config.format.schema: unsupported keyword")).toBe(true);
  expect(registro.detalhe).toHaveLength(200);
  expect(JSON.stringify(aviso.mock.calls)).not.toMatch(/privado|conhecer a marca/);
});

it("se o 400 continua sem o schema, vai para o Gemini com a categoria e o detalhe cortado", async () => {
  const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
  create.mockRejectedValue(erro400("messages: invalid request"));
  gemini.mockResolvedValue(aprovado);
  await expect(chamarModeloAgente("p", conversa)).resolves.toEqual({ texto: aprovado, provedor: "gemini" });
  expect(create).toHaveBeenCalledTimes(2);
  expect(gemini).toHaveBeenCalledTimes(1);
  expect(aviso).toHaveBeenLastCalledWith(expect.any(String), {
    provedor: "claude", categoria: "requisicao", status: 400, detalhe: "messages: invalid request", fallback: "gemini",
  });
});

it.each([401, 403])("chave recusada (%i) cai no Gemini com aviso claro, sem nova tentativa no Claude", async (status) => {
  const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
  create.mockRejectedValue(erroApi(status));
  gemini.mockResolvedValue(aprovado);
  await expect(chamarModeloAgente("p", conversa)).resolves.toEqual({ texto: aprovado, provedor: "gemini" });
  expect(create).toHaveBeenCalledTimes(1);
  expect(aviso).toHaveBeenCalledWith(expect.stringContaining("ANTHROPIC_API_KEY"), {
    provedor: "claude", categoria: "chave", status, detalhe: `${status} {"type":"error"}`, fallback: "gemini",
  });
});

it("não recorre ao Gemini sem a chave dele nem em recusa ou resposta vazia", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  create.mockRejectedValue(erroApi(529));
  vi.stubEnv("GEMINI_API_KEY", "");
  await expect(chamarModeloAgente("p", conversa)).rejects.toThrow("API Claude sobrecarregada.");
  create.mockReset();
  create.mockRejectedValue(erro400("schema"));
  await expect(chamarModeloAgente("p", conversa)).rejects.toThrow("A API Claude recusou a requisição (400).");
  vi.stubEnv("GEMINI_API_KEY", "chave-gemini-sintetica");
  create.mockReset();
  create.mockResolvedValue(respostaTexto("", { content: [], stop_reason: "refusal" }));
  await expect(chamarModeloAgente("p", conversa)).rejects.toThrow("A IA recusou a mensagem.");
  expect(create).toHaveBeenCalledTimes(1);
  create.mockReset();
  create.mockResolvedValue(respostaTexto("", { content: [], stop_reason: "end_turn" }));
  await expect(chamarModeloAgente("p", conversa)).rejects.toMatchObject({ categoria: "resposta" });
  expect(gemini).not.toHaveBeenCalled();
});

it("gera a resposta do agente pelo Claude e mantém a segunda tentativa no Gemini após o fallback", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  create.mockResolvedValueOnce(respostaTexto(aprovado));
  const r = await gerarRespostaAgente(configInicialAgente, [{ role: "user", content: "Quero conhecer a marca." }], {});
  expect(r).toMatchObject({ estado: "agente", resposta: expect.stringContaining("loja") });
  expect(create).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0][0].output_config.format.schema).toBe(SCHEMA_RESPOSTA_AGENTE);
  // Owner 10/12/2026 ("arrume o tempo de resposta"): low effort and a short timeout, so a slow Claude
  // call falls back to Gemini instead of keeping the lead waiting up to 45 s.
  expect(create.mock.calls[0][0].output_config.effort).toBe("low");
  expect(opcoesCliente.mock.calls[0][0]).toMatchObject({ timeout: TEMPO_MODELO_AGENTE_MS });
  expect(TEMPO_MODELO_AGENTE_MS).toBeLessThanOrEqual(15_000);

  create.mockReset();
  create.mockRejectedValue(new Anthropic.APIConnectionTimeoutError());
  const rejeitado = JSON.stringify({ resposta: "Temos frete grátis!", dados: {}, encaminhar: false, motivo: "", situacao: "indefinido" });
  gemini.mockResolvedValueOnce(rejeitado).mockResolvedValueOnce(aprovado);
  const segunda = await gerarRespostaAgente(configInicialAgente, [{ role: "user", content: "Quero conhecer a marca." }], {});
  expect(segunda.resposta).not.toContain("grátis");
  expect(create).toHaveBeenCalledTimes(1);
  expect(gemini).toHaveBeenCalledTimes(2);
});

it("o schema de saída estruturada aceita só o formato que o servidor valida", () => {
  const exemplo = {
    resposta: "Oi",
    dados: { nome: { valor: "Ana", evidencia: "Sou Ana" } },
    encaminhar: false,
    motivo: "",
    situacao: "revenda",
  };
  expect(resultadoAgenteSchema.parse(exemplo)).toMatchObject(exemplo);
  const props = SCHEMA_RESPOSTA_AGENTE.properties as Record<string, { properties?: object; enum?: string[] }>;
  expect(Object.keys(props.dados.properties ?? {})).toEqual(
    Object.keys(resultadoAgenteSchema.shape.dados.shape).filter((k) => k !== "minimo_revenda"),
  );
  expect(props.situacao.enum).toContain("oferta_terceiros");
  expect(JSON.stringify(SCHEMA_RESPOSTA_AGENTE)).not.toMatch(/minLength|maxLength|minimum|maximum/);
});

const saldoBaixo = "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.";
const limiteGemini = () => Object.assign(new Error("Limite de uso da API Gemini atingido."), { status: 429 });
const simular = async (diagnostico = novoDiagnosticoModeloAgente()) => {
  const mensagens = [{ role: "user" as const, content: "Quero conhecer a marca." }];
  try {
    const r = await gerarRespostaAgente(configInicialAgente, mensagens, {}, undefined, false, null, diagnostico);
    return { r, erro: undefined as unknown, diagnostico };
  } catch (erro) {
    return { r: undefined, erro, diagnostico };
  }
};

it("400 de saldo esgotado vira categoria crédito e cai direto no Gemini, sem repetir sem schema", async () => {
  const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
  create.mockRejectedValue(erro400(saldoBaixo));
  const falha = await chamarClaude("p", conversa).catch((e: unknown) => e);
  expect(falha).toMatchObject({ categoria: "credito", status: 400, message: "Crédito insuficiente na Anthropic." });
  create.mockReset();
  create.mockRejectedValue(erro400(saldoBaixo));
  gemini.mockResolvedValue(aprovado);
  await expect(chamarModeloAgente("p", conversa)).resolves.toEqual({ texto: aprovado, provedor: "gemini" });
  expect(create).toHaveBeenCalledTimes(1);
  expect(aviso).toHaveBeenCalledWith(expect.stringContaining("Crédito insuficiente"), expect.objectContaining({ categoria: "credito", status: 400 }));
});

it("diagnóstico do simulador: Claude respondeu", async () => {
  create.mockResolvedValue(respostaTexto(aprovado));
  const { r, diagnostico } = await simular();
  expect(r).toMatchObject({ estado: "agente" });
  expect(diagnostico).toEqual({ chaveAnthropic: true, provedor: "claude" });
  expect(gemini).not.toHaveBeenCalled();
});

it("diagnóstico do simulador: Claude 401 cai no Gemini e registra categoria e status, sem a chave", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  create.mockRejectedValue(erroApi(401));
  gemini.mockResolvedValue(aprovado);
  const { r, diagnostico } = await simular();
  expect(r).toMatchObject({ estado: "agente" });
  expect(diagnostico).toEqual({
    chaveAnthropic: true,
    provedor: "gemini",
    falhaClaude: { categoria: "chave", rotulo: "chave recusada", status: 401, detalhe: "401 {\"type\":\"error\"}" },
  });
  expect(JSON.stringify(diagnostico)).not.toMatch(/chave-sintetica|conhecer a marca|corpo privado/);
});

it("diagnóstico do simulador: crédito esgotado no Claude e limite no Gemini geram erro que cita os dois", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  create.mockRejectedValue(erro400(saldoBaixo + " " + "x".repeat(300)));
  gemini.mockRejectedValue(limiteGemini());
  const { erro, diagnostico } = await simular();
  expect((erro as Error).message).toBe("Claude: crédito insuficiente na Anthropic (400) · Gemini: limite de uso");
  expect(diagnostico.falhaClaude).toMatchObject({ categoria: "credito", status: 400 });
  expect(diagnostico.falhaClaude?.detalhe?.startsWith("Your credit balance is too low")).toBe(true);
  expect(diagnostico.falhaClaude?.detalhe).toHaveLength(200);
  expect(diagnostico.provedor).toBeUndefined();
});

it("diagnóstico do simulador: sem ANTHROPIC_API_KEY usa o Gemini e, se ele falhar, o erro diz que falta a chave", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  gemini.mockResolvedValue(aprovado);
  const ok = await simular();
  expect(ok.diagnostico).toEqual({ chaveAnthropic: false, provedor: "gemini" });
  expect(create).not.toHaveBeenCalled();

  gemini.mockReset();
  gemini.mockRejectedValue(limiteGemini());
  const { erro } = await simular();
  expect((erro as Error).message).toBe("Claude: sem ANTHROPIC_API_KEY · Gemini: limite de uso");
});

it("diagnóstico do simulador: Claude com falha e Gemini sem chave também citam os dois", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("GEMINI_API_KEY", "");
  create.mockRejectedValue(erroApi(401));
  const { erro } = await simular();
  expect((erro as Error).message).toBe("Claude: chave recusada (401) · Gemini: sem GEMINI_API_KEY");
});

it("sem coletor (worker), o erro do Gemini continua o original, com status para o backoff", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  create.mockRejectedValue(erroApi(401));
  gemini.mockRejectedValue(limiteGemini());
  await expect(chamarModeloAgente("p", conversa)).rejects.toMatchObject({ message: "Limite de uso da API Gemini atingido.", status: 429 });
});
