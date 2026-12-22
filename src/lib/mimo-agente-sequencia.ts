import {
  assuntoAtendimentoAgente,
  encerramentoRevendaAgente,
  memoriaClienteAgente,
  motivoObrigatorioAgente,
  ofertaDeTerceirosAgente,
  semNegocioHojeAgente,
  ultimoBlocoAgente,
  type DadosAgente,
  type MensagemAgente,
  type ResultadoAgente,
} from "./mimo-agente";
import { lembreteAgente } from "./mimo-agente-lembretes";
import { ABERTURA_AGENTE, PERGUNTA_ASSUNTO_AGENTE, PERGUNTA_NOME_AGENTE, SAUDACAO_ABERTURA_AGENTE } from "./mimo-agente-opcoes";

const SO_SAUDACAO = /^(?:(?:oi+|ola|opa|bom dia|boa tarde|boa noite|tudo bem|tudo bom|e ai)[!,?.\s]*)+$/;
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
  if (pergunta === ABERTURA_AGENTE) return `${SAUDACAO_ABERTURA_AGENTE} ${resposta}\n\n${PERGUNTA_ASSUNTO_AGENTE}`;
  return `${resposta}\n\n${pergunta}`;
}

/**
 * Owner's rule (21/12/2026, replaces the name-first rule of 07/12/2026): every new lead starts with the profile
 * menu, whatever the first message says (ad text, price list, representative...). The choice then follows its
 * own flow; resale and distribution ask only the missing name, state and branch. Only opt-out, a request for a
 * person, support, sponsorship, a wrong contact, another company's advertising and a lead who sells nothing
 * today leave the sequence. Conversations opened before with the name question get the menu after the name.
 * A mere greeting right after the menu gets the same menu, which the worker does not send again.
 */
export function sequenciaInicialAgente(
  mensagens: MensagemAgente[],
  salvos: DadosAgente,
): ResultadoAgente | null {
  const respostas = mensagens.filter((m) => m.role === "assistant" && !lembreteAgente(m.content));
  if (mensagens.at(-1)?.role !== "user") return null;
  const bloco = ultimoBlocoAgente(mensagens);
  const saudacaoAposMenu = respostas.length === 1 && respostas[0].content.trim().endsWith(PERGUNTA_ASSUNTO_AGENTE) &&
    SO_SAUDACAO.test(bloco.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim());
  if (!saudacaoAposMenu && (respostas.length > 1 || (respostas[0] && !respostas[0].content.trim().endsWith(PERGUNTA_NOME_AGENTE))))
    return null;
  if (["parar", "atendimento_humano", "patrocinio"].includes(motivoObrigatorioAgente(bloco) ?? "")) return null;
  if (assuntoAtendimentoAgente(bloco) === "suporte") return null;
  if (encerramentoRevendaAgente(mensagens, salvos) || ofertaDeTerceirosAgente(mensagens) || semNegocioHojeAgente(bloco)) return null;
  const dados = memoriaClienteAgente(mensagens, salvos);
  // A name from the resale form drops the greeting; a name in this first message does not.
  const conhecido = respostas.length > 0 || (!!dados.nome && !bloco.includes(dados.nome.evidencia));
  return {
    resposta: comResposta(conhecido ? PERGUNTA_ASSUNTO_AGENTE : ABERTURA_AGENTE, bloco),
    dados,
    estado: "agente",
    encaminhar: false,
    motivo: "",
    resumo: "",
  };
}
