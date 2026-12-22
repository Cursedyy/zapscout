import {
  PERGUNTA_ASSUNTO_AGENTE,
  PERGUNTA_MARKETING_AGENTE,
  PERGUNTA_MARKETING_LEMBRETE_AGENTE,
  perguntaMenuFinalAgente,
  rotulosPerguntaAgente,
} from "./mimo-agente-opcoes";

/**
 * Follow-up reminders of the WhatsApp agent. Owner's rule (03/12/2026): every lead ends in one of two
 * outcomes, qualified and handed to the team, or disqualified. A silent lead gets one reminder, 1h after
 * its last message (migration 0107; stages 2-5 below only serve rows sent or queued before it);
 * after 10 days of silence the database disqualifies the lead (motivo "sem_resposta").
 *
 * When the agent was waiting for an answer that moves the qualification forward (name, state, branch,
 * minimum order, profile menu...), the reminder repeats that question so the lead answers it directly.
 * A button question goes out WITHOUT the buttons (owner, 04/12/2026: the same selection message was sent
 * again at 1h and 3h): the reminder quotes the options as text and points to the buttons already sent.
 * That repeated reminder is removed from the history the agent reads, so the answer is understood
 * exactly as if it had been given to the original question.
 */

type Mensagem = { role: "user" | "assistant"; content: string };

/** Start of the agent's own request for the data a handoff needs (kept here so reminders recognize it). */
export const PREFIXO_DADOS_ENCAMINHAMENTO = "Para encaminhar seu atendimento, preciso de ";

export const ETAPA_FINAL_FOLLOWUP_AGENTE = 5;

/** Intro of a reminder that repeats the pending question; the question follows after a blank line. */
const INTROS_PERGUNTA: Record<number, string> = {
  1: "Para seguir com o seu atendimento, só preciso desta resposta:",
  2: "Assim que puder, me responda para eu continuar te ajudando:",
  3: "Passando para retomar nossa conversa. Falta só esta resposta:",
  4: "Ainda tem interesse em seguir com a MiMo? Se sim, é só me responder:",
  5: "Como não tive retorno, vou encerrar seu atendimento por aqui em breve. Se ainda tiver interesse, é só me responder:",
};
const INTRO_REVENDA_4 = "Ainda tem interesse na revenda MiMo? Se sim, é só me responder:";

/** Reminders without a pending question, by stage. Stages 1-3 keep the texts used before 03/12/2026. */
const GENERICOS = {
  revenda: {
    1: "Ficou alguma dúvida sobre a revenda? Podemos retomar de onde paramos.",
    2: "Se quiser retomar a conversa sobre a revenda MiMo, estou por aqui para ajudar.",
    3: "Passando para saber se você ainda pensa na revenda MiMo. Quando quiser, é só responder que seguimos de onde paramos.",
    4: "Ainda tem interesse na revenda MiMo? Se quiser, é só responder que seguimos de onde paramos.",
    5: "Como não tive retorno, vou encerrar seu atendimento por aqui em breve. Se ainda tiver interesse na revenda MiMo, é só responder esta mensagem.",
  },
  outro: {
    1: "Ficou alguma dúvida sobre a revenda MiMo? Se ainda tiver interesse, estou por aqui para te ajudar.",
    2: "Ainda tem interesse em conhecer a revenda MiMo? Se quiser continuar nossa conversa, estou por aqui para ajudar.",
    3: "Passando para saber se posso te ajudar com algo da MiMo. Quando quiser, é só responder por aqui.",
    4: "Ainda posso te ajudar com algo da MiMo? É só responder por aqui.",
    5: "Como não tive retorno, vou encerrar seu atendimento por aqui em breve. Se precisar de algo da MiMo, é só responder esta mensagem.",
  },
} as const;
/** Texts of the profile-menu reminders sent before 03/12/2026 (now the menu itself is repeated). */
const GENERICOS_LEGADO = [
  "Se quiser continuar nossa conversa, estou por aqui para ajudar.",
  "Ficou alguma dúvida? É só responder por aqui que eu te ajudo.",
];
const TODOS_GENERICOS = new Set<string>([
  ...Object.values(GENERICOS.revenda),
  ...Object.values(GENERICOS.outro),
  ...GENERICOS_LEGADO,
]);
const TODAS_INTROS = [...Object.values(INTROS_PERGUNTA), INTRO_REVENDA_4];

const SAUDACAO = /^Olá(?:, [^!\n]{1,40})?! /u;
const corpo = (texto: string) => {
  const t = texto.trim();
  return SAUDACAO.test(t) ? t.replace(SAUDACAO, "") : null;
};

/** True for a reminder that repeats the pending question (removed from the history the agent reads). */
export function lembreteComPerguntaAgente(texto: string) {
  const c = corpo(texto);
  return !!c && TODAS_INTROS.some((intro) => c.startsWith(`${intro}\n\n`));
}

/** True for any follow-up reminder text the agent sends (or sent), with or without a question. */
export function lembreteAgente(texto: string) {
  const c = corpo(texto);
  return !!c && (TODOS_GENERICOS.has(c) || lembreteComPerguntaAgente(texto));
}

/** History without the reminders that repeated a question: the lead's answer goes to the original one. */
export function semLembretesComPerguntaAgente<T extends Mensagem>(mensagens: T[]) {
  return mensagens.filter((m) => m.role !== "assistant" || !lembreteComPerguntaAgente(m.content));
}

/**
 * The question the lead left unanswered: taken from the agent's reply to the lead's last message, or from the
 * message before it when nothing went out (a repetition left unsent).
 * A button question is returned whole so the buttons go out again; the handoff data request is
 * returned whole; otherwise the last sentence ending in "?" (none when the reply asked nothing).
 */
export function perguntaPendenteAgente(mensagens: Mensagem[]) {
  const historico = semLembretesComPerguntaAgente(mensagens);
  const ultimoLead = historico.map((m) => m.role).lastIndexOf("user");
  const doAgente = (m: Mensagem) => m.role === "assistant";
  const resposta = (historico.slice(ultimoLead + 1).find(doAgente) ?? historico.filter(doAgente).at(-1))?.content.trim();
  if (!resposta || lembreteAgente(resposta)) return undefined;
  const menu = perguntaMenuFinalAgente(resposta);
  if (menu) return menu === PERGUNTA_MARKETING_AGENTE ? PERGUNTA_MARKETING_LEMBRETE_AGENTE : menu;
  if (
    resposta.startsWith(PREFIXO_DADOS_ENCAMINHAMENTO) &&
    resposta.endsWith("?") &&
    resposta.length <= 300
  )
    return resposta;
  const pergunta = resposta.match(/(?:^|[.!?\n]\s*)([^.!?\n][^.!?\n]*\?)$/u)?.[1]?.trim();
  return pergunta && pergunta.length >= 8 ? pergunta : undefined;
}

/** Greeting with the lead's first name when it looks like a name. */
export function saudacaoLembreteAgente(nome?: string) {
  const primeiro = nome?.trim().split(/\s+/)[0];
  return primeiro && /^[\p{L}\p{M}][\p{L}\p{M}'’.-]{0,39}$/u.test(primeiro)
    ? `Olá, ${primeiro}!`
    : "Olá!";
}

/** "A, B ou C". */
const listaOpcoes = (rotulos: string[]) =>
  rotulos.length > 1 ? `${rotulos.slice(0, -1).join(", ")} ou ${rotulos[rotulos.length - 1]}` : rotulos.join("");

/**
 * The pending question as a reminder repeats it. A button question is followed by its options as text,
 * so the reminder never ends with the menu question: no buttons are attached and the menu is not sent
 * again (the buttons of the original message keep working).
 */
function perguntaDoLembrete(pergunta: string) {
  const rotulos = rotulosPerguntaAgente(pergunta);
  return rotulos?.length
    ? `${pergunta}\n\nÉ só tocar em uma das opções da mensagem acima ou responder por escrito: ${listaOpcoes(rotulos)}.`
    : pergunta;
}

/**
 * Text of reminder `etapa` (1-5). With a pending question the reminder repeats it after a blank line
 * (a button question as text, without buttons); otherwise a generic text, resale or not.
 */
export function textoLembreteAgente(p: {
  etapa: number;
  mensagens: Mensagem[];
  nome?: string;
  revenda: boolean;
}) {
  const etapa = Math.min(Math.max(Math.trunc(p.etapa) || 1, 1), ETAPA_FINAL_FOLLOWUP_AGENTE) as
    1 | 2 | 3 | 4 | 5;
  const saudacao = saudacaoLembreteAgente(p.nome);
  const pergunta = perguntaPendenteAgente(p.mensagens);
  if (pergunta) {
    const intro =
      etapa === 4 && p.revenda && pergunta !== PERGUNTA_ASSUNTO_AGENTE
        ? INTRO_REVENDA_4
        : INTROS_PERGUNTA[etapa];
    return `${saudacao} ${intro}\n\n${perguntaDoLembrete(pergunta)}`;
  }
  return `${saudacao} ${GENERICOS[p.revenda ? "revenda" : "outro"][etapa]}`;
}
