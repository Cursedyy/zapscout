export type ParteMensagemGemini =
  { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

export type MensagemGemini =
  | { role: "user" | "assistant"; content: string }
  | { role: "user"; content: ParteMensagemGemini[] };

type GeminiResposta = {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  error?: { message?: string };
};

function partesGemini(content: string | ParteMensagemGemini[]) {
  if (typeof content === "string") return [{ text: content }];
  return content.map((part) => {
    if (part.type === "text") return { text: part.text };
    const match = part.image_url.url.match(/^data:((?:image|audio)\/[a-z0-9.+-]+);base64,([\s\S]+)$/i);
    if (!match) throw new Error("A imagem ou o áudio da conversa está em formato inválido.");
    return { inlineData: { mimeType: match[1], data: match[2] } };
  });
}

/**
 * 429 keeps the same message; `status` and the suggested wait (Retry-After header or the
 * google.rpc.RetryInfo "retryDelay") ride along so callers can back off without parsing text.
 */
function erroLimiteGemini(res: Response, data: GeminiResposta | undefined) {
  let segundos: number | undefined;
  const cabecalho = Number(res.headers?.get?.("retry-after"));
  if (Number.isFinite(cabecalho) && cabecalho > 0) segundos = cabecalho;
  const detalhes = (data?.error as { details?: { retryDelay?: unknown }[] } | undefined)?.details;
  for (const d of Array.isArray(detalhes) ? detalhes : []) {
    const m = typeof d?.retryDelay === "string" ? d.retryDelay.match(/^(\d+(?:\.\d+)?)s$/) : null;
    if (m && segundos === undefined) segundos = Number(m[1]);
  }
  return Object.assign(new Error("Limite de uso da API Gemini atingido."), {
    status: 429,
    ...(segundos !== undefined ? { retryAfterS: Math.ceil(segundos) } : {}),
  });
}

export const MODELO_GEMINI_PADRAO = "gemini-3.6-flash";
/** Already used in production (lead score, classification): answers when the default is unavailable. */
export const MODELOS_GEMINI_RESERVA = ["gemini-3.1-flash-lite"];
/** Share of the total timeout the default model may use when a reserve exists, so the reserve still gets time. */
export const FRACAO_TEMPO_MODELO_PADRAO = 0.6;

/** Server errors (500, 502, 503, 504) are worth another model. */
export function geminiSobrecarregado(erro: unknown): boolean {
  const status = (erro as { status?: unknown } | null)?.status;
  return typeof status === "number" && [500, 502, 503, 504].includes(status);
}

/**
 * Worth another model: server errors, a 429 (each Gemini model has its own quota) and a timeout.
 * A refused key, an invalid request or an empty reply are not.
 */
export function geminiTrocaModelo(erro: unknown): boolean {
  if (geminiSobrecarregado(erro)) return true;
  if ((erro as { status?: unknown } | null)?.status === 429) return true;
  const nome = (erro as { name?: unknown } | null)?.name;
  return nome === "TimeoutError" || nome === "AbortError";
}

/**
 * Calls the given model. Only when the caller keeps the default model, a server error, 429 or timeout
 * moves on to the reserve models within the same total timeout (the default model gets at most
 * FRACAO_TEMPO_MODELO_PADRAO of it). If every model fails the last error is thrown, so a 429 still
 * carries its status and Retry-After for the caller's backoff. Any other error is thrown as before.
 */
export async function chamarGemini(
  systemPrompt: string,
  mensagens: MensagemGemini[],
  model?: string,
  opcoes: { timeoutMs?: number } = {},
): Promise<string> {
  if (model !== undefined && model !== MODELO_GEMINI_PADRAO)
    return chamarModeloGemini(systemPrompt, mensagens, model, opcoes);
  const total = opcoes.timeoutMs ?? 45000;
  const prazo = Date.now() + total;
  const modelos = [MODELO_GEMINI_PADRAO, ...MODELOS_GEMINI_RESERVA];
  let ultimoErro: unknown;
  for (const [i, modelo] of modelos.entries()) {
    const restante = prazo - Date.now();
    if (restante <= 0) break;
    const temReserva = i < modelos.length - 1;
    const tempo = temReserva
      ? Math.min(restante, Math.ceil(total * FRACAO_TEMPO_MODELO_PADRAO))
      : restante;
    try {
      return await chamarModeloGemini(systemPrompt, mensagens, modelo, { timeoutMs: tempo });
    } catch (erro) {
      if (!geminiTrocaModelo(erro)) throw erro;
      ultimoErro = erro;
      console.warn("[Gemini] troca_modelo", {
        modelo,
        motivo: (erro as { status?: number; name?: string }).status ?? (erro as Error).name,
      });
    }
  }
  throw ultimoErro;
}

async function chamarModeloGemini(
  systemPrompt: string,
  mensagens: MensagemGemini[],
  model: string,
  opcoes: { timeoutMs?: number } = {},
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  const temImagem = mensagens.some((mensagem) => Array.isArray(mensagem.content));
  if (!apiKey) throw new Error("GEMINI_API_KEY não configurada no servidor.");

  const modelo = model.replace(/^google\//i, "");
  if (!/^[a-z0-9.-]+$/i.test(modelo)) throw new Error("Modelo Gemini inválido.");
  const contents = mensagens
    .map((mensagem) => ({
      role: mensagem.role === "assistant" ? "model" : "user",
      parts: partesGemini(mensagem.content),
    }))
    .filter((mensagem) => mensagem.parts.length > 0);
  if (!contents.length) throw new Error("A conversa não contém mensagens para analisar.");

  const res = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(modelo) +
      ":generateContent",
    {
      method: "POST",
      signal: AbortSignal.timeout(opcoes.timeoutMs ?? 45000),
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
      }),
    },
  );

  let data: GeminiResposta;
  try {
    data = (await res.json()) as GeminiResposta;
  } catch {
    if (res.status === 429) throw erroLimiteGemini(res, undefined);
    if (res.status >= 500)
      throw Object.assign(new Error("Erro na API Gemini (" + res.status + "): resposta sem JSON"), {
        status: res.status,
      });
    throw new Error("A API Gemini retornou uma resposta inválida.");
  }
  if (!res.ok) {
    if (res.status === 429) throw erroLimiteGemini(res, data);
    if (res.status === 401 || res.status === 403)
      throw new Error("A chave da API Gemini foi recusada.");
    if (res.status === 400 && temImagem)
      throw new Error("Erro IA (" + res.status + ") ao analisar imagem.");
    throw Object.assign(
      new Error(
        "Erro na API Gemini (" +
          res.status +
          "): " +
          String(data.error?.message ?? "falha sem detalhes").slice(0, 200),
      ),
      { status: res.status },
    );
  }

  const texto = (data.candidates?.[0]?.content?.parts ?? [])
    .map((part) => part.text ?? "")
    .join("")
    .trim();
  if (!texto) {
    throw new Error(
      "A API Gemini não retornou texto" +
        (data.candidates?.[0]?.finishReason ? " (" + data.candidates[0].finishReason + ")" : "."),
    );
  }
  return texto;
}
