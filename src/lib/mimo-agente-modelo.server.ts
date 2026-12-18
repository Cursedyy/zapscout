import { Buffer } from "node:buffer";
import { chamarGemini, type MensagemGemini } from "./gemini.server";
import {
  chamarClaude,
  chamarClaudeComFallback,
  ErroClaude,
  MODELO_CLAUDE_AGENTE,
  ROTULOS_ERRO_CLAUDE,
  textoPromptSistema,
  type CategoriaErroClaude,
  type PromptSistema,
} from "./claude.server";
import type { ImagemWhatsApp } from "./uazapi.server";
import {contextoAprendizadoAgente} from './mimo-agente-aprendizado';
import {
  finalizarResultadoAgente,
  coletaEncaminhamentoPendenteAgente,
  respostaContingenciaAgente,
  respostaDeterministicaAgente,
  contextoCriativoAgente,
  type AssuntoCriativoAgente,
  promptAgentePartes,
  revisaoRespostaAgente,
  type ConfigAgente,
  type DadosAgente,
  type MensagemAgente,
  camposAgente,
  camposSondagemAgente,
  situacoesAgente,
  promptLeituraMetaAgente,
  leituraMetaAgente,
  ultimoBlocoAgente,
} from "./mimo-agente";
export type MensagemAgenteComImagem = MensagemAgente & { imagem?: ImagemWhatsApp };

const evidenciaJson = {
  type: "object",
  properties: { valor: { type: "string" }, evidencia: { type: "string" } },
  required: ["valor", "evidencia"],
  additionalProperties: false,
};
/** Structured-output shape of resultadoAgenteSchema; lengths and evidence stay validated by the server. */
export const SCHEMA_RESPOSTA_AGENTE: Record<string, unknown> = {
  type: "object",
  properties: {
    resposta: { type: "string" },
    dados: {
      type: "object",
      properties: Object.fromEntries([...camposAgente, ...camposSondagemAgente].map((k) => [k, evidenciaJson])),
      additionalProperties: false,
    },
    encaminhar: { type: "boolean" },
    motivo: { type: "string" },
    situacao: { type: "string", enum: [...situacoesAgente] },
  },
  required: ["resposta", "dados", "encaminhar", "motivo", "situacao"],
  additionalProperties: false,
};

export type ProvedorAgente = "claude" | "gemini";
export type RespostaModeloAgente = { texto: string; provedor: ProvedorAgente };

/**
 * Which provider answered, for the management-only simulator. Never carries conversation
 * content or the key itself: only whether ANTHROPIC_API_KEY exists and, when Claude failed
 * before the fallback, its category, HTTP status and the API's own message cut to 200 chars.
 */
export type DiagnosticoModeloAgente = {
  provedor?: ProvedorAgente;
  chaveAnthropic: boolean;
  falhaClaude?: { categoria: CategoriaErroClaude; rotulo: string; status?: number; detalhe?: string };
};

export function novoDiagnosticoModeloAgente(): DiagnosticoModeloAgente {
  return { chaveAnthropic: !!process.env.ANTHROPIC_API_KEY };
}

function resumoFalhaClaude(d: DiagnosticoModeloAgente): string {
  if (!d.chaveAnthropic) return "sem ANTHROPIC_API_KEY";
  const f = d.falhaClaude;
  if (!f) return "não usado";
  return f.rotulo + (f.status ? " (" + f.status + ")" : "");
}

function resumoFalhaGemini(erro: unknown): string {
  const mensagem = erro instanceof Error ? erro.message : String(erro);
  if ((erro as { status?: unknown })?.status === 429 || /limite de uso/i.test(mensagem)) return "limite de uso";
  if (/GEMINI_API_KEY não configurada/.test(mensagem)) return "sem GEMINI_API_KEY";
  if (/chave da API Gemini foi recusada/.test(mensagem)) return "chave recusada";
  return mensagem.replace(/\.$/, "");
}

/** Both providers failed: the simulator's error names each one. */
function erroDosDoisProvedores(d: DiagnosticoModeloAgente, gemini: string): Error {
  return new Error("Claude: " + resumoFalhaClaude(d) + " · Gemini: " + gemini);
}

/**
 * Claude Haiku answers when ANTHROPIC_API_KEY is set; otherwise Gemini, as before.
 * - 400 with the structured-output schema: one more Claude attempt without it (the prompt also asks for JSON).
 * - Quota, overload, timeout, network, 5xx, 400 and a refused key (401/403): one Gemini attempt when its key exists.
 * - A refusal or an empty reply is not retried; the caller keeps its fallback text.
 * The prompt may come split (PromptSistema): Claude caches the stable part; Gemini gets both joined.
 */
export async function chamarModeloAgente(
  systemPrompt: PromptSistema,
  mensagens: MensagemGemini[],
  opcoes: { timeoutMs?: number; somenteGemini?: boolean; diagnostico?: DiagnosticoModeloAgente } = {},
): Promise<RespostaModeloAgente> {
  const diag = opcoes.diagnostico;
  const gemini = async (): Promise<RespostaModeloAgente> => {
    let texto: string;
    try {
      texto = await chamarGemini(textoPromptSistema(systemPrompt), mensagens, undefined, { timeoutMs: opcoes.timeoutMs });
    } catch (erro) {
      // Production keeps Gemini's own error (its status drives retries); only the simulator rewrites it.
      throw diag ? erroDosDoisProvedores(diag, resumoFalhaGemini(erro)) : erro;
    }
    if (diag) diag.provedor = "gemini";
    return { texto, provedor: "gemini" };
  };
  if (diag) diag.chaveAnthropic = !!process.env.ANTHROPIC_API_KEY;
  if (!process.env.ANTHROPIC_API_KEY || opcoes.somenteGemini) return gemini();
  return chamarClaudeComFallback<RespostaModeloAgente>({
    rotulo: "[mimo-agente]",
    schema: SCHEMA_RESPOSTA_AGENTE,
    claude: async (schema) => {
      // First replies of 05–07/12/2026 took 27–48 s: Claude ran into the 45 s default timeout before
      // Gemini answered. With TEMPO_MODELO_AGENTE_MS and no SDK retry, a slow call falls back at once.
      const texto = await chamarClaude(systemPrompt, mensagens, MODELO_CLAUDE_AGENTE, {
        timeoutMs: opcoes.timeoutMs, schema, effort: "low", maxRetries: opcoes.timeoutMs ? 0 : undefined,
      });
      if (diag) {
        diag.provedor = "claude";
        delete diag.falhaClaude;
      }
      return { texto, provedor: "claude" };
    },
    gemini,
    aoFalharClaude: (falha) => {
      if (diag && falha instanceof ErroClaude)
        diag.falhaClaude = {
          categoria: falha.categoria,
          rotulo: ROTULOS_ERRO_CLAUDE[falha.categoria],
          ...(falha.status ? { status: falha.status } : {}),
          ...(falha.detalhe ? { detalhe: falha.detalhe.slice(0, 200) } : {}),
        };
    },
    semChaveGemini: (falha) => (diag ? erroDosDoisProvedores(diag, "sem GEMINI_API_KEY") : falha),
  });
}

/** Per provider call (owner 10/12/2026: "arrume o tempo de resposta"). A slow Claude call falls back to
 * Gemini after this, instead of the 45 s default that left leads waiting almost a minute. */
export const TEMPO_MODELO_AGENTE_MS = 15_000;

/** The model reads the answer to the Meta Ads state/branch question and the server checks each field.
 * Null (no such question pending, or the model failed) leaves the reading to the fixed rules. */
export async function lerRespostaMetaAgente(mensagens: MensagemAgente[]) {
  const prompt = promptLeituraMetaAgente(mensagens);
  if (!prompt) return null;
  try {
    // 8 s per provider: a slow reading must not hold the reply; the fixed rules still answer.
    const modelo = await chamarModeloAgente(prompt, [{ role: "user", content: ultimoBlocoAgente(mensagens) }], { timeoutMs: 8_000 });
    return leituraMetaAgente(mensagens, JSON.parse(modelo.texto.replace(/^```(?:json)?\s*|\s*```$/g, "")));
  } catch (erro) {
    console.warn("[mimo-agente] leitura do Meta Ads falhou:", erro instanceof Error ? erro.message : erro);
    return null;
  }
}

export async function gerarRespostaAgente(
  config: ConfigAgente,
  mensagens: MensagemAgenteComImagem[],
  dados: DadosAgente,
  aprendizado?: unknown,
  catalogoApresentado = false,
  criativo: AssuntoCriativoAgente | null = null,
  /** Simulator only: filled with the provider that answered (see DiagnosticoModeloAgente). */
  diagnostico?: DiagnosticoModeloAgente,
) {
  const temImagem = mensagens.some((m) => m.role === "user" && m.imagem);
  const deterministica = respostaDeterministicaAgente(config, mensagens, dados, catalogoApresentado, true, temImagem, criativo);
  let revisao = deterministica ? revisaoRespostaAgente(mensagens, deterministica) : null;
  const coletandoParaEncaminhar = deterministica && coletaEncaminhamentoPendenteAgente([
    { role: "assistant", content: deterministica.resposta },
  ]);
  if (deterministica && !coletandoParaEncaminhar && (!revisao || deterministica.estado !== "agente")) {
    return deterministica;
  }
  const instrucoesRevisao = () => revisao === "dado_ja_informado"
    ? "A conversa já contém o dado que você tentou pedir. Use a informação do cliente e avance."
    : revisao === "repeticao"
      ? "A conversa já contém a mesma resposta ou pergunta. Retome a dúvida pendente ou faça uma clarificação específica, sem reformular a pergunta repetida."
      : "";
  const mensagensGemini = mensagens.map((m): MensagemGemini => {
    if (m.role !== "user" || !m.imagem) return { role: m.role, content: m.content };
    const base64 = Buffer.from(m.imagem.bytes).toString("base64");
    return {
      role: "user",
      content: [
        ...(m.content ? [{ type: "text" as const, text: m.content }] : []),
        { type: "image_url", image_url: { url: `data:${m.imagem.mime};base64,${base64}` } },
      ],
    };
  });
  // Stable first (cached by Claude on every turn of every lead with the same configuration and
  // style profile); this lead's data, the ad subject and the revision note go after it.
  const partes = promptAgentePartes(config, dados);
  const estavel = partes.estavel + contextoAprendizadoAgente(aprendizado);
  const variavel = partes.variavel + contextoCriativoAgente(criativo);
  let somenteGemini = false;
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const modelo = await chamarModeloAgente(
      {
        estavel,
        variavel: tentativa === 0
          ? `${variavel}\n${instrucoesRevisao()}`
          : `${variavel}\nA tentativa anterior foi rejeitada pela validação do servidor. Reformule de forma curta, sem links, valores ou condições comerciais, inclusive ao mencioná-los como exemplos ou ressalvas. Não afirme que enviou ou vai anexar um arquivo. Retome do último passo da conversa e peça apenas o próximo dado básico que ainda faltar. Não antecipe informações de pagamento ou entrega. ${instrucoesRevisao()}`,
      },
      mensagensGemini,
      { somenteGemini, diagnostico, timeoutMs: TEMPO_MODELO_AGENTE_MS },
    );
    // After a fallback the second attempt stays on Gemini instead of waiting on Claude again.
    somenteGemini = modelo.provedor === "gemini";
    const bruto = modelo.texto;
    try {
      const resultado = finalizarResultadoAgente(
        config,
        mensagens,
        dados,
        JSON.parse(bruto.replace(/^```(?:json)?\s*|\s*```$/g, "")),
        new Date(), catalogoApresentado, true,
      );
      revisao = revisaoRespostaAgente(mensagens, resultado);
      if (!revisao) return resultado;
    } catch (erro) {
      // Retry only a rejected reply, never transport, parsing or schema failures.
      if (!(erro instanceof Error) || erro.message !== "agente_resposta_nao_aprovada") throw erro;
    }
  }
  return respostaContingenciaAgente(config, mensagens, dados, catalogoApresentado, temImagem);
}
