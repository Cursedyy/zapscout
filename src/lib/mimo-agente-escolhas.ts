import type { DadosAgente, MensagemAgente, ResultadoAgente } from "./mimo-agente";
import { FORMULARIO_INFLUENCER_AGENTE, FORMULARIO_REPRESENTANTE_AGENTE } from "./mimo-agente-formularios";
import {
  PERGUNTA_ASSUNTO_AGENTE,
  PERGUNTA_RAMO_AGENTE,
  PERGUNTA_RAMO_DISTRIBUICAO_AGENTE,
  REINICIO_PERFIL_AGENTE,
  escolhaPerfilAgente,
  respondeOutroMenuAgente,
  rotuloRevendaPerfilAgente,
} from "./mimo-agente-opcoes";

/**
 * The lead tapped two different options of the profile menu ("Revendedor(a)" and then
 * "Influenciador(a)"). Following either flow is a guess, and mixing them sent the influencer
 * form right after the lead agreed to the resale minimum. Ask again for a single choice.
 *
 * Only fires on the turn a profile button arrives, so conversations already under way are not
 * reopened; the repeated menu becomes the new starting point for counting choices. So does the
 * representative/influencer form: a resale button tapped after it is a new choice, not a second one
 * (case 04/12/2026, the conversation is reopened by migration 0083).
 */
export function escolhasDuplasAgente(
  mensagens: MensagemAgente[],
  dados: DadosAgente,
): ResultadoAgente | null {
  const errada = escolhaErradaAgente(mensagens, dados);
  if (errada) return errada;
  const insistencia = insistenciaSemEscolhaAgente(mensagens, dados);
  if (insistencia) return insistencia;
  const doAgente = mensagens.map((m) => m.role === "assistant");
  const menu = mensagens
    .map((m) => m.role === "assistant" && m.content.trim().endsWith(PERGUNTA_ASSUNTO_AGENTE))
    .lastIndexOf(true);
  if (menu < 0) return null;
  const formulario = mensagens
    .map((m) => m.role === "assistant" && [FORMULARIO_REPRESENTANTE_AGENTE, FORMULARIO_INFLUENCER_AGENTE].includes(m.content.trim()))
    .lastIndexOf(true);
  if (formulario > menu) return null;
  const ultimaResposta = doAgente.lastIndexOf(true);
  const escolhas: string[] = [];
  let chegouAgora = false;
  let perguntaAnterior = mensagens[menu].content;
  for (let i = menu + 1; i < mensagens.length; i++) {
    const m = mensagens[i];
    if (m.role === "assistant") {
      perguntaAnterior = m.content;
      continue;
    }
    for (const linha of m.content.split("\n")) {
      const rotulo = escolhaPerfilAgente(linha);
      // "Quero revender" also answers the resale-interest buttons: that is not a second choice.
      if (!rotulo || respondeOutroMenuAgente(perguntaAnterior, linha)) continue;
      if (!escolhas.includes(rotulo)) escolhas.push(rotulo);
      if (i > ultimaResposta) chegouAgora = true;
    }
  }
  // Resale or distribution plus Representante is resale (owner 21/12/2026), not a double choice.
  const unicas = escolhas.some(rotuloRevendaPerfilAgente) ? escolhas.filter((e) => e !== "Representante") : escolhas;
  // Two resale answers ("Quero revender" and then "Mercado") say the same thing.
  if (unicas.length < 2 || !chegouAgora || unicas.every(rotuloRevendaPerfilAgente)) return null;
  const lista = `${unicas.slice(0, -1).join(", ")} e ${unicas.at(-1)}`;
  return {
    resposta: `Recebi mais de uma resposta sua: ${lista}. Para eu te atender do jeito certo, escolha só uma opção.\n\n${PERGUNTA_ASSUNTO_AGENTE}`,
    dados,
    estado: "agente",
    encaminhar: false,
    motivo: "",
    resumo: `Lead marcou mais de uma opção no menu de perfil (${lista}); pedida uma única escolha.`,
  };
}

const INICIO_PEDIDO_UMA_ESCOLHA = "Recebi mais de uma resposta sua";
const INICIO_REPETICAO_UMA_ESCOLHA = "Ainda preciso de uma única escolha";
const mencionaPerfil = /\b(?:revend\w*|distribui\w*|representa\w*|influenc\w*|consum\w*|parceri\w*|fornece\w*|emporio|mercado|farmacia|negocio)/;

/**
 * Right after "Recebi mais de uma resposta sua", the lead answered something else (typically the
 * state question that went out first, since each tap is answered on its own: case 09/12/2026,
 * "Minas Gerais" after Distribuidor(a) + Influenciador(a)). The profile is still unresolved, so the
 * single-choice menu is repeated once instead of following one of the two guesses. A reply that names
 * a profile in words counts as the choice; after the repetition the normal flow goes on (no loop).
 */
function insistenciaSemEscolhaAgente(
  mensagens: MensagemAgente[],
  dados: DadosAgente,
): ResultadoAgente | null {
  const ultimaDoAgente = mensagens.map((m) => m.role === "assistant").lastIndexOf(true);
  if (ultimaDoAgente < 0) return null;
  const ultima = mensagens[ultimaDoAgente].content.trim();
  if (!ultima.startsWith(INICIO_PEDIDO_UMA_ESCOLHA) || !ultima.endsWith(PERGUNTA_ASSUNTO_AGENTE)) return null;
  const turno = mensagens.slice(ultimaDoAgente + 1).filter((m) => m.role === "user");
  if (!turno.length) return null;
  const escolheu = turno.some((m) =>
    m.content.split("\n").some((l) => !!escolhaPerfilAgente(l) || mencionaPerfil.test(normalizarTurno(l))));
  if (escolheu) return null;
  return {
    resposta: `${INICIO_REPETICAO_UMA_ESCOLHA} para te atender do jeito certo.\n\n${PERGUNTA_ASSUNTO_AGENTE}`,
    dados,
    estado: "agente",
    encaminhar: false,
    motivo: "",
    resumo: "Lead respondeu outra coisa depois do pedido de escolha única do perfil; menu repetido.",
  };
}

const normalizarTurno = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
// "Acho q apertei errado", "ops, cliquei no botão errado", "me enganei na opção", "escolhi errado".
const prefixoErro = String.raw`(?:(?:ops|opa|eita|ih|oi|ola|desculp[ae]|perdao|foi mal|nossa|acho (?:que|q)|eu|sem querer)\s+)*`;
const fraseErro = String.raw`(?:(?:apertei|cliquei|toquei|marquei|escolhi|selecionei)(?:\s+(?:n[oa]|[oa]|em))?(?:\s+(?:botao|opcao|resposta))?\s+errad[oa]|(?:apertei|cliquei|toquei|marquei|escolhi|selecionei)\s+(?:n[oa]|[oa])\s+(?:botao|opcao)\s+errad[oa]|(?:botao|opcao)\s+errad[oa]|me enganei(?:\s+n[oa]\s+(?:botao|opcao))?|errei(?:\s+[oa]\s+(?:botao|opcao))?)`;
const turnoEscolhaErrada = new RegExp(
  String.raw`^${prefixoErro}${fraseErro}(?:\s+(?:desculp[ae]|foi mal|sorry))?$`,
);

/**
 * "Acho q apertei errado" right after a profile button: the lead picked the wrong option, not a
 * contact by mistake. The answer was saved as the distributor branch and the lead was handed off
 * (case 04/12/2026). Show the profile menu again; the new choice becomes the starting point.
 * Without a profile button tapped since the last menu, the existing "contact by mistake" rule applies.
 */
export function escolhaErradaAgente(
  mensagens: MensagemAgente[],
  dados: DadosAgente,
): ResultadoAgente | null {
  const ultimaDoAgente = mensagens.map((m) => m.role === "assistant").lastIndexOf(true);
  const turno = mensagens.slice(ultimaDoAgente + 1).filter((m) => m.role === "user");
  if (!turno.length || !turno.every((m) => turnoEscolhaErrada.test(normalizarTurno(m.content))))
    return null;
  const menu = mensagens
    .map((m) => m.role === "assistant" && m.content.trim().endsWith(PERGUNTA_ASSUNTO_AGENTE))
    .lastIndexOf(true);
  if (menu < 0) return null;
  let perguntaAnterior = mensagens[menu].content;
  const escolheu = mensagens.slice(menu + 1, ultimaDoAgente + 1).some((m) => {
    if (m.role === "assistant") {
      perguntaAnterior = m.content;
      return false;
    }
    return m.content
      .split("\n")
      .some((l) => !!escolhaPerfilAgente(l) && !respondeOutroMenuAgente(perguntaAnterior, l));
  });
  if (!escolheu) return null;
  return {
    resposta: `Sem problemas! Vamos de novo.\n\n${PERGUNTA_ASSUNTO_AGENTE}`,
    dados,
    estado: "agente",
    encaminhar: false,
    motivo: "",
    resumo: "Lead disse que escolheu a opção errada no menu de perfil; menu enviado de novo.",
  };
}

/** "Não tenho distribuidora", "tem que ter distribuidora? não tenho", "não sou distribuidor", "ainda não tenho". */
const semDistribuidora = /\bnao (?:tenho|possuo|sou|tem)\b|\bnao\b[^\n]{0,20}\bdistribuid|\bdistribuid[^\n]{0,25}\bnao\b|^(?:ainda )?nao$/;
/**
 * Answer to the distributor branch question saying the lead has no distributor (case 07/12/2026, Adri:
 * "Tem ter distribuidora nao tenho", then "Era pra mim mesmo"), also after the generic branch question when the
 * answer is about a distributor (15/12/2026). It is not a branch: marking it
 * "(ramo não informado)" handed a would-be consumer to the team. The profile menu goes out again
 * (same restart as "apertei errado"), so the lead picks reseller, own use, etc.
 */
export function semDistribuidoraAgente(
  mensagens: MensagemAgente[],
  dados: DadosAgente,
): ResultadoAgente | null {
  const ultimaDoAgente = mensagens.map((m) => m.role === "assistant").lastIndexOf(true);
  const pergunta = ultimaDoAgente < 0 ? "" : mensagens[ultimaDoAgente].content.trim();
  const distribuidora = pergunta.endsWith(PERGUNTA_RAMO_DISTRIBUICAO_AGENTE);
  if (!distribuidora && !pergunta.endsWith(PERGUNTA_RAMO_AGENTE)) return null;
  const turno = mensagens.slice(ultimaDoAgente + 1).filter((m) => m.role === "user").map((m) => normalizarTurno(m.content));
  // The generic branch question only counts when the lead talks about a distributor ("não tenho loja" keeps its own path).
  if (!turno.some((t) => semDistribuidora.test(t) && (distribuidora || /\bdistribuid/.test(t)))) return null;
  return {
    resposta: `${REINICIO_PERFIL_AGENTE} Não precisa ter distribuidora.\n\n${PERGUNTA_ASSUNTO_AGENTE}`,
    dados,
    estado: "agente",
    encaminhar: false,
    motivo: "",
    resumo: "Lead disse que não tem distribuidora; menu de perfil enviado de novo.",
  };
}
