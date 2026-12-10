import {
  assuntoAtendimentoAgente,
  encerramentoRevendaAgente,
  memoriaClienteAgente,
  motivoObrigatorioAgente,
  ofertaDeTerceirosAgente,
  ultimoBlocoAgente,
  type DadosAgente,
  type MensagemAgente,
  type ResultadoAgente,
} from "./mimo-agente";
import { lembreteAgente } from "./mimo-agente-lembretes";
import { ABERTURA_AGENTE, PERGUNTA_ASSUNTO_AGENTE, PERGUNTA_NOME_AGENTE } from "./mimo-agente-opcoes";
import { respostaProdutoAgente } from "./mimo-agente-produtos";
import { respostaAprovadaAgente } from "./mimo-agente-respostas-aprovadas";

/**
 * A question the server can answer from approved data (owner-approved answers, product sheets) is answered
 * before the sequence question (case 10/12/2026: "Essas panquequinhas são sem leite e glúten?" got only the
 * opening and then only the profile buttons). The sequence question stays last, so its buttons still go out.
 */
function comResposta(pergunta: string, bloco: string) {
  // Only an actual question: ad template texts ("Sou de uma loja Mundo Verde...", "...no Nordeste, Centro-Oeste e Norte.")
  // must keep the plain sequence.
  const resposta = bloco.includes("?") ? respostaAprovadaAgente(bloco) ?? respostaProdutoAgente(bloco, 300) : null;
  if (!resposta) return pergunta;
  if (pergunta === ABERTURA_AGENTE) {
    const saudacao = ABERTURA_AGENTE.slice(0, -PERGUNTA_NOME_AGENTE.length).trim();
    return `${saudacao} ${resposta}\n\n${PERGUNTA_NOME_AGENTE}`;
  }
  return `${resposta}\n\n${pergunta}`;
}

/**
 * Owner's rule (07/12/2026): every new lead starts with the name and then the profile buttons, whatever
 * the first message says (ad text, price list, representative...). The choice then follows its own flow.
 * Only opt-out, a request for a person, support, sponsorship, a wrong contact and another company's
 * advertising leave the sequence. A reply that is not a name still gets the buttons, never a dead end.
 */
export function sequenciaInicialAgente(
  mensagens: MensagemAgente[],
  salvos: DadosAgente,
): ResultadoAgente | null {
  const respostas = mensagens.filter((m) => m.role === "assistant" && !lembreteAgente(m.content));
  if (mensagens.at(-1)?.role !== "user") return null;
  if (respostas.length > 1 || (respostas[0] && !respostas[0].content.trim().endsWith(PERGUNTA_NOME_AGENTE)))
    return null;
  const bloco = ultimoBlocoAgente(mensagens);
  if (["parar", "atendimento_humano", "patrocinio"].includes(motivoObrigatorioAgente(bloco) ?? "")) return null;
  if (assuntoAtendimentoAgente(bloco) === "suporte") return null;
  if (encerramentoRevendaAgente(mensagens, salvos) || ofertaDeTerceirosAgente(mensagens)) return null;
  const dados = memoriaClienteAgente(mensagens, salvos);
  return {
    resposta: comResposta(respostas.length || dados.nome ? PERGUNTA_ASSUNTO_AGENTE : ABERTURA_AGENTE, bloco),
    dados,
    estado: "agente",
    encaminhar: false,
    motivo: "",
    resumo: "",
  };
}
