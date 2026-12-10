import {
  motivoObrigatorioAgente,
  respostaAutomaticaAgente,
  respostaEntregaPedidoAgente,
  ultimoBlocoAgente,
  type ConfigAgente,
  type MensagemAgente,
  type ResultadoAgente,
} from "./mimo-agente";
import { respostaPoliticaAgente } from "./mimo-agente-politica";
import { respostaProdutoAgente } from "./mimo-agente-produtos";
import { respostaAprovadaAgente } from "./mimo-agente-respostas-aprovadas";

/** Limit of fixed answers after one handoff; the database applies the same cap (mimo-agente-pos-encaminhamento.sql). */
export const LIMITE_RESPOSTAS_POS_ENCAMINHAMENTO = 3;

/**
 * After the handoff, while nobody from the team has acted (owner 10/12/2026, after a lead asked
 * "a gente paga os 1000 e vocês trazem a mercadoria" one minute after being handed off and got silence):
 * the agent answers ONLY questions with an approved fixed text. It never qualifies, asks, escalates,
 * sends files or calls the model; anything else is left for the team (null = nothing is sent).
 * The conversation stays with the team: the result keeps estado "humano" and is marked
 * modo "pos_encaminhamento", which the database requires to authorize the send.
 */
export function respostaPosEncaminhamentoAgente(
  c: ConfigAgente,
  mensagens: MensagemAgente[],
  resumo: string,
): ResultadoAgente | null {
  const bloco = ultimoBlocoAgente(mensagens).trim();
  if (!bloco || respostaAutomaticaAgente(bloco)) return null;
  // Audio, images and files are for the team.
  if (/\[(?:audio|áudio|imagem|arquivo|documento|video|vídeo|figurinha)[^\]]*\]/i.test(bloco))
    return null;
  const obrigatorio = motivoObrigatorioAgente(bloco, c);
  if (
    obrigatorio === "parar" ||
    obrigatorio === "atendimento_humano" ||
    obrigatorio === "recusa_dados"
  )
    return null;
  const texto =
    respostaAprovadaAgente(bloco) ??
    respostaEntregaPedidoAgente(c, mensagens, bloco) ??
    respostaProdutoAgente(bloco, c.tamanho) ??
    respostaPoliticaAgente(c, mensagens);
  if (!texto) return null;
  // The same answer is never repeated: a second identical question waits for the team.
  if (mensagens.some((m) => m.role === "assistant" && m.content === texto)) return null;
  return {
    resposta: texto,
    dados: {},
    estado: "humano",
    encaminhar: false,
    motivo: "",
    resumo,
    modo: "pos_encaminhamento",
  };
}
