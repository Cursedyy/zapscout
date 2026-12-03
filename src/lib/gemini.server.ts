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
    const match = part.image_url.url.match(/^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i);
    if (!match) throw new Error("A imagem da conversa está em formato inválido.");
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

export async function chamarGemini(
  systemPrompt: string,
  mensagens: MensagemGemini[],
  model = "gemini-3.6-flash",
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
    throw new Error("A API Gemini retornou uma resposta inválida.");
  }
  if (!res.ok) {
    if (res.status === 429) throw erroLimiteGemini(res, data);
    if (res.status === 401 || res.status === 403)
      throw new Error("A chave da API Gemini foi recusada.");
    if (res.status === 400 && temImagem)
      throw new Error("Erro IA (" + res.status + ") ao analisar imagem.");
    throw new Error(
      "Erro na API Gemini (" +
        res.status +
        "): " +
        String(data.error?.message ?? "falha sem detalhes").slice(0, 200),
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
