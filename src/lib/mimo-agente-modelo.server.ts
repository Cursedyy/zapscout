import { Buffer } from "node:buffer";
import { chamarGemini, type MensagemGemini } from "./gemini.server";
import {
  chamarClaude,
  ErroClaude,
  erroComFallbackClaude,
  MODELO_CLAUDE_AGENTE,
  ROTULOS_ERRO_CLAUDE,
  type CategoriaErroClaude,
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
  promptAgente,
  revisaoRespostaAgente,
  type ConfigAgente,
  type DadosAgente,
  type MensagemAgente,
  camposAgente,
  camposSondagemAgente,
  situacoesAgente,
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

/** Log fields for a Claude failure: category, status and the API's 400 text, never conversation content. */
function registroErroClaude(erro: ErroClaude) {
  return {
    provedor: "claude",
    categoria: erro.categoria,
    ...(erro.status ? { status: erro.status } : {}),
    ...(erro.detalhe ? { detalhe: erro.detalhe } : {}),
  };
}

/**
 * Claude Haiku answers when ANTHROPIC_API_KEY is set; otherwise Gemini, as before.
 * - 400 with the structured-output schema: one more Claude attempt without it (the prompt also asks for JSON).
 * - Quota, overload, timeout, network, 5xx, 400 and a refused key (401/403): one Gemini attempt when its key exists.
 * - A refusal or an empty reply is not retried; the caller keeps its fallback text.
 */
export async function chamarModeloAgente(
  systemPrompt: string,
  mensagens: MensagemGemini[],
  opcoes: { timeoutMs?: number; somenteGemini?: boolean; diagnostico?: DiagnosticoModeloAgente } = {},
): Promise<RespostaModeloAgente> {
  const diag = opcoes.diagnostico;
  const gemini = async (): Promise<RespostaModeloAgente> => {
    let texto: string;
    try {
      texto = await chamarGemini(systemPrompt, mensagens, undefined, { timeoutMs: opcoes.timeoutMs });
    } catch (erro) {
      // Production keeps Gemini's own error (its status drives retries); only the simulator rewrites it.
      throw diag ? erroDosDoisProvedores(diag, resumoFalhaGemini(erro)) : erro;
    }
    if (diag) diag.provedor = "gemini";
    return { texto, provedor: "gemini" };
  };
  const claude = async (schema?: Record<string, unknown>): Promise<RespostaModeloAgente> => {
    const texto = await chamarClaude(systemPrompt, mensagens, MODELO_CLAUDE_AGENTE, { timeoutMs: opcoes.timeoutMs, schema });
    if (diag) {
      diag.provedor = "claude";
      delete diag.falhaClaude;
    }
    return { texto, provedor: "claude" };
  };
  if (diag) diag.chaveAnthropic = !!process.env.ANTHROPIC_API_KEY;
  if (!process.env.ANTHROPIC_API_KEY || opcoes.somenteGemini) return gemini();
  let falha: unknown;
  try {
    return await claude(SCHEMA_RESPOSTA_AGENTE);
  } catch (erro) {
    falha = erro;
  }
  if (falha instanceof ErroClaude && falha.categoria === "requisicao" && falha.status === 400) {
    console.warn("[mimo-agente] Claude recusou a requisição com schema; tentando sem saída estruturada", registroErroClaude(falha));
    try {
      return await claude();
    } catch (erro) {
      falha = erro;
    }
  }
  if (diag && falha instanceof ErroClaude) {
    diag.falhaClaude = {
      categoria: falha.categoria,
      rotulo: ROTULOS_ERRO_CLAUDE[falha.categoria],
      ...(falha.status ? { status: falha.status } : {}),
      ...(falha.detalhe ? { detalhe: falha.detalhe.slice(0, 200) } : {}),
    };
  }
  if (diag && erroComFallbackClaude(falha) && !process.env.GEMINI_API_KEY)
    throw erroDosDoisProvedores(diag, "sem GEMINI_API_KEY");
  if (!erroComFallbackClaude(falha) || !process.env.GEMINI_API_KEY) throw falha;
  console.warn(
    falha.categoria === "chave"
      ? "[mimo-agente] Chave da API Claude recusada (verifique ANTHROPIC_API_KEY); usando Gemini"
      : falha.categoria === "credito"
        ? "[mimo-agente] Crédito insuficiente na Anthropic; usando Gemini"
        : "[mimo-agente] Claude indisponível, tentando Gemini",
    { ...registroErroClaude(falha), fallback: "gemini" },
  );
  return gemini();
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
  const prompt = promptAgente(config, dados)+contextoCriativoAgente(criativo)+contextoAprendizadoAgente(aprendizado);
  let somenteGemini = false;
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const modelo = await chamarModeloAgente(
      tentativa === 0
        ? `${prompt}\n${instrucoesRevisao()}`
        : `${prompt}\nA tentativa anterior foi rejeitada pela validação do servidor. Reformule de forma curta, sem links, valores ou condições comerciais, inclusive ao mencioná-los como exemplos ou ressalvas. Não afirme que enviou ou vai anexar um arquivo. Retome do último passo da conversa e peça apenas o próximo dado básico que ainda faltar. Não antecipe informações de pagamento ou entrega. ${instrucoesRevisao()}`,
      mensagensGemini,
      { somenteGemini, diagnostico },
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
