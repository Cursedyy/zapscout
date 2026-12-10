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
    resposta: respostas.length || dados.nome ? PERGUNTA_ASSUNTO_AGENTE : ABERTURA_AGENTE,
    dados,
    estado: "agente",
    encaminhar: false,
    motivo: "",
    resumo: "",
  };
}
