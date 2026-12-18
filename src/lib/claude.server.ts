import Anthropic from "@anthropic-ai/sdk";
import type { MensagemGemini, ParteMensagemGemini } from "./gemini.server";

export const MODELO_CLAUDE_AGENTE = "claude-haiku-5-5";

/** Why a Claude call failed, without any provider body (it can echo private conversation content). */
export type CategoriaErroClaude =
  | "chave"
  | "credito"
  | "limite"
  | "sobrecarga"
  | "servidor"
  | "tempo"
  | "conexao"
  | "requisicao"
  | "recusa"
  | "resposta";

export class ErroClaude extends Error {
  readonly categoria: CategoriaErroClaude;
  /** HTTP status returned by the API, when the request reached it. */
  readonly status?: number;
  /** The API's own validation text for a 400, cut to 200 characters; never the request body. */
  readonly detalhe?: string;
  /** Seconds the API asked to wait (Retry-After of a 429), when it said so. */
  readonly retryAfterS?: number;
  constructor(
    categoria: CategoriaErroClaude,
    mensagem: string,
    extra: { status?: number; detalhe?: string; retryAfterS?: number } = {},
  ) {
    super(mensagem);
    this.name = "ErroClaude";
    this.categoria = categoria;
    this.status = extra.status;
    this.detalhe = extra.detalhe;
    if (extra.retryAfterS) this.retryAfterS = extra.retryAfterS;
  }
}

/** Short Portuguese label for diagnostics shown to management (never provider text). */
export const ROTULOS_ERRO_CLAUDE: Record<CategoriaErroClaude, string> = {
  chave: "chave recusada",
  credito: "crédito insuficiente na Anthropic",
  limite: "limite de uso",
  sobrecarga: "API sobrecarregada",
  servidor: "erro no servidor da Anthropic",
  tempo: "tempo esgotado",
  conexao: "falha de conexão",
  requisicao: "requisição recusada",
  recusa: "a IA recusou a mensagem",
  resposta: "resposta vazia",
};

/**
 * Failures another provider may still answer. Besides quota, overload, timeout, network and 5xx,
 * an invalid request (400) or a refused key (401/403) is a systematic setup problem that would
 * otherwise drop every reply into the fallback text, and so is a 400 for an exhausted Anthropic
 * credit balance ("credito"). A refusal or an empty reply is not retried.
 */
export function erroComFallbackClaude(erro: unknown): erro is ErroClaude {
  return (
    erro instanceof ErroClaude &&
    ["limite", "sobrecarga", "servidor", "tempo", "conexao", "requisicao", "chave", "credito"].includes(erro.categoria)
  );
}

export type OpcoesClaude = {
  timeoutMs?: number;
  /** SDK retries on timeout/overload (default 1). A caller with its own fallback may pass 0. */
  maxRetries?: number;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  maxTokens?: number;
  /** JSON schema for structured outputs; the reply then always parses as this shape. */
  schema?: Record<string, unknown>;
};

type MimeImagem = Anthropic.Base64ImageSource["media_type"];
const MIMES_IMAGEM: readonly MimeImagem[] = ["image/jpeg", "image/png", "image/gif", "image/webp"];

// The API requires the conversation to open and close with the customer. A WhatsApp history
// may open with a proactive MiMo message (e.g. a campaign) or, rarely, end with one.
export const INICIO_CONVERSA_CLAUDE = "[Início da conversa]";
export const SEM_RESPOSTA_CLAUDE = "[O cliente ainda não respondeu à última mensagem]";

function parteClaude(parte: ParteMensagemGemini): Anthropic.ContentBlockParam | null {
  if (parte.type === "text") return parte.text.trim() ? { type: "text", text: parte.text } : null;
  const match = parte.image_url.url.match(/^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i);
  if (!match) throw new ErroClaude("requisicao", "A imagem da conversa está em formato inválido.");
  const mime = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  if (!MIMES_IMAGEM.includes(mime as MimeImagem))
    throw new ErroClaude("requisicao", "A imagem da conversa está em formato inválido.");
  return { type: "image", source: { type: "base64", media_type: mime as MimeImagem, data: match[2] } };
}

/** Converts the agent's Gemini-shaped history into Messages API turns. */
export function mensagensClaude(mensagens: MensagemGemini[]): Anthropic.MessageParam[] {
  const convertidas: Anthropic.MessageParam[] = [];
  for (const m of mensagens) {
    if (typeof m.content === "string") {
      if (m.content.trim()) convertidas.push({ role: m.role, content: m.content });
      continue;
    }
    const partes = m.content.map(parteClaude).filter((p): p is Anthropic.ContentBlockParam => !!p);
    if (partes.length) convertidas.push({ role: "user", content: partes });
  }
  if (!convertidas.length) throw new ErroClaude("requisicao", "A conversa não contém mensagens para analisar.");
  // Keep the opening MiMo messages for context behind a neutral customer turn: dropping them
  // would hide what a short reply such as "Sim, quero" answers.
  if (convertidas[0].role === "assistant") convertidas.unshift({ role: "user", content: INICIO_CONVERSA_CLAUDE });
  // No prefill on this model: the last turn must be the customer's.
  if (convertidas[convertidas.length - 1].role === "assistant")
    convertidas.push({ role: "user", content: SEM_RESPOSTA_CLAUDE });
  return convertidas;
}

/** The API's validation message (e.g. a schema it cannot compile), never the request itself. */
function detalheErroApi(erro: InstanceType<typeof Anthropic.APIError>): string {
  const corpo = erro.error as { error?: { message?: unknown } } | undefined;
  const texto = typeof corpo?.error?.message === "string" ? corpo.error.message : erro.message;
  return texto.replace(/\s+/g, " ").trim().slice(0, 200);
}

export function erroApiClaude(erro: unknown, temImagem: boolean): unknown {
  if (erro instanceof ErroClaude) return erro;
  if (erro instanceof Anthropic.APIConnectionTimeoutError)
    return new ErroClaude("tempo", "Tempo esgotado na API Claude.");
  if (erro instanceof Anthropic.APIConnectionError)
    return new ErroClaude("conexao", "Falha de conexão com a API Claude.");
  const status = erro instanceof Anthropic.APIError ? erro.status : undefined;
  if (erro instanceof Anthropic.RateLimitError) {
    const retryAfterS = Number(erro.headers?.get?.("retry-after"));
    return new ErroClaude("limite", "Limite de uso da API Claude atingido.", {
      status,
      ...(Number.isFinite(retryAfterS) && retryAfterS > 0 ? { retryAfterS: Math.ceil(retryAfterS) } : {}),
    });
  }
  if (erro instanceof Anthropic.AuthenticationError || erro instanceof Anthropic.PermissionDeniedError)
    // The provider's own message says why (invalid, disabled key, organization): shown in the simulator.
    return new ErroClaude("chave", "A chave da API Claude foi recusada.", { status, detalhe: detalheErroApi(erro) });
  if (erro instanceof Anthropic.InternalServerError || (erro instanceof Anthropic.APIError && (erro.status ?? 0) >= 500))
    return new ErroClaude(erro.status === 529 ? "sobrecarga" : "servidor", "API Claude sobrecarregada.", { status });
  if (erro instanceof Anthropic.BadRequestError) {
    const detalhe = detalheErroApi(erro);
    // An exhausted balance is a 400 too, but a billing setup problem rather than a bad request.
    if (/credit balance/i.test(detalhe))
      return new ErroClaude("credito", "Crédito insuficiente na Anthropic.", { status, detalhe });
    return new ErroClaude(
      "requisicao",
      temImagem ? "Erro IA (400) ao analisar imagem." : "A API Claude recusou a requisição (400).",
      { status, detalhe },
    );
  }
  if (erro instanceof Anthropic.APIError)
    return new ErroClaude("requisicao", "Erro na API Claude (" + (erro.status ?? "sem status") + ").", { status });
  return erro;
}

/**
 * A system prompt as one text or split in two for prompt caching: `estavel` (identity, approved
 * configuration and rules, identical on every turn) is sent first with cache_control, `variavel`
 * (this lead's data and per-turn instructions) after it without. The cache is a prefix match, so
 * anything that changes per turn must stay in `variavel` or it invalidates the cached prompt.
 */
export type PromptSistema = string | { estavel: string; variavel?: string };

/** The same prompt as one text (Gemini and logs): the stable part, then the variable one. */
export function textoPromptSistema(prompt: PromptSistema): string {
  if (typeof prompt === "string") return prompt;
  return prompt.variavel ? `${prompt.estavel}\n${prompt.variavel}` : prompt.estavel;
}

export function blocosSistemaClaude(prompt: PromptSistema): Anthropic.TextBlockParam[] {
  const estavel = typeof prompt === "string" ? prompt : prompt.estavel;
  const variavel = typeof prompt === "string" ? "" : (prompt.variavel ?? "");
  return [
    { type: "text", text: estavel, cache_control: { type: "ephemeral" } },
    ...(variavel.trim() ? [{ type: "text" as const, text: variavel }] : []),
  ];
}

export async function chamarClaude(
  systemPrompt: PromptSistema,
  mensagens: MensagemGemini[],
  model = MODELO_CLAUDE_AGENTE,
  opcoes: OpcoesClaude = {},
): Promise<string> {
  // A key pasted with a trailing space or line break must not be sent as is.
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) throw new ErroClaude("chave", "ANTHROPIC_API_KEY não configurada no servidor.");
  const temImagem = mensagens.some((m) => Array.isArray(m.content));
  const messages = mensagensClaude(mensagens);

  const client = new Anthropic({ apiKey, timeout: opcoes.timeoutMs ?? 45000, maxRetries: opcoes.maxRetries ?? 1 });
  let resposta: Anthropic.Message;
  try {
    // Haiku 5.5: no temperature/top_p/top_k (400) and no budget_tokens; adaptive thinking is on
    // by default and spends from max_tokens, so effort is the only depth control.
    resposta = await client.messages.create({
      model,
      max_tokens: opcoes.maxTokens ?? 4000,
      system: blocosSistemaClaude(systemPrompt),
      messages,
      output_config: {
        effort: opcoes.effort ?? "low",
        ...(opcoes.schema ? { format: { type: "json_schema" as const, schema: opcoes.schema } } : {}),
      },
    });
  } catch (erro) {
    throw erroApiClaude(erro, temImagem);
  }

  if (resposta.stop_reason === "refusal") throw new ErroClaude("recusa", "A IA recusou a mensagem.");
  // A response may open with thinking blocks; only text blocks carry the reply.
  const texto = resposta.content
    .map((bloco) => (bloco.type === "text" ? bloco.text : ""))
    .join("")
    .trim();
  if (!texto) {
    if (resposta.stop_reason === "max_tokens" || resposta.stop_reason === "model_context_window_exceeded")
      throw new ErroClaude("resposta", "A API Claude atingiu o limite de tokens sem responder.");
    throw new ErroClaude("resposta", "A API Claude não retornou texto (" + resposta.stop_reason + ").");
  }
  return texto;
}

/** Log fields for a Claude failure: category, status and the API's 400 text, never conversation content. */
export function registroErroClaude(erro: ErroClaude) {
  return {
    provedor: "claude",
    categoria: erro.categoria,
    ...(erro.status ? { status: erro.status } : {}),
    ...(erro.detalhe ? { detalhe: erro.detalhe } : {}),
  };
}

/**
 * Claude first, Gemini as the fallback (shared by the attendance agent and the conversation audit):
 * - 400 with the structured-output schema: one more Claude attempt without it (the prompt also asks for JSON).
 * - A failure erroComFallbackClaude accepts (and `permitirFallback` does not veto): one Gemini attempt
 *   when GEMINI_API_KEY exists; without the key, `semChaveGemini` decides what is thrown.
 * - A refusal or an empty reply is not retried: the Claude failure is thrown.
 */
export async function chamarClaudeComFallback<T>(o: {
  /** Log prefix, e.g. "[mimo-agente]". */
  rotulo: string;
  schema?: Record<string, unknown>;
  claude: (schema?: Record<string, unknown>) => Promise<T>;
  gemini: () => Promise<T>;
  /** Claude's final failure, before the fallback decision (diagnostics). */
  aoFalharClaude?: (falha: unknown) => void;
  /** Extra veto on the fallback, e.g. the audit keeps a Claude 429 to itself. */
  permitirFallback?: (falha: ErroClaude) => boolean;
  /** Error to throw when the fallback applies but GEMINI_API_KEY is missing (default: the Claude failure). */
  semChaveGemini?: (falha: ErroClaude) => unknown;
}): Promise<T> {
  let falha: unknown;
  try {
    return await o.claude(o.schema);
  } catch (erro) {
    falha = erro;
  }
  if (o.schema && falha instanceof ErroClaude && falha.categoria === "requisicao" && falha.status === 400) {
    console.warn(`${o.rotulo} Claude recusou a requisição com schema; tentando sem saída estruturada`, registroErroClaude(falha));
    try {
      return await o.claude();
    } catch (erro) {
      falha = erro;
    }
  }
  o.aoFalharClaude?.(falha);
  if (!erroComFallbackClaude(falha) || (o.permitirFallback && !o.permitirFallback(falha))) throw falha;
  if (!process.env.GEMINI_API_KEY) throw o.semChaveGemini ? o.semChaveGemini(falha) : falha;
  console.warn(
    falha.categoria === "chave"
      ? `${o.rotulo} Chave da API Claude recusada (verifique ANTHROPIC_API_KEY); usando Gemini`
      : falha.categoria === "credito"
        ? `${o.rotulo} Crédito insuficiente na Anthropic; usando Gemini`
        : `${o.rotulo} Claude indisponível, tentando Gemini`,
    { ...registroErroClaude(falha), fallback: "gemini" },
  );
  return o.gemini();
}
