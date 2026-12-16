import {
  assuntoAtendimentoAgente,
  encerramentoRevendaAgente,
  faltantesEncaminhamentoAgente,
  memoriaClienteAgente,
  motivoObrigatorioAgente,
  objetivoConsumoAgente,
  ofertaDeTerceirosAgente,
  ultimoBlocoAgente,
  type DadosAgente,
  type MensagemAgente,
  type ResultadoAgente,
} from "./mimo-agente";
import { lembreteAgente } from "./mimo-agente-lembretes";
import {
  MARCA_QUALIFICACAO_PILOTO_B,
  PERGUNTA_ASSUNTO_AGENTE,
  PERGUNTA_CATALOGO_PILOTO_B,
  PERGUNTA_NOME_AGENTE,
  perguntaMinimoNoTextoAgente,
  qualificacaoPilotoBNoTexto,
  RECUSA_CATALOGO_PILOTO_B,
  TRANSICAO_PILOTO_B,
  transicaoPilotoBNoTexto,
} from "./mimo-agente-opcoes";
import { respostaProdutoAgente } from "./mimo-agente-produtos";
import { respostaAprovadaAgente } from "./mimo-agente-respostas-aprovadas";

export { TRANSICAO_PILOTO_B, transicaoPilotoBNoTexto } from "./mimo-agente-opcoes";

/**
 * A×B pilot of the commercial journey (sales management, 16 to 18/12/2026).
 * A = the current flow (name → state → branch → minimum → team).
 * B = humanized opening → catalog offer → profile, state and branch (the A questions, without the minimum)
 *     → catalog sent → handed to the sales consultant right away, who approaches the lead within 5 minutes
 *     without waiting for a new reply. The three questions came in on 16/12/2026 (owner), during the pilot.
 * Only conversations that START inside the window are split; after it everybody is in A again.
 * Claims the material asks to validate (portfolio leadership, "up to 50%", Top 100 benefits) are left out.
 */
export const PILOTO_AB = {
  /** 16/12/2026 00:00 to 18/12/2026 23:59:59 in Brasília (UTC-3). */
  inicio: Date.parse("2026-12-16T03:00:00Z"),
  fim: Date.parse("2026-12-19T03:00:00Z"),
} as const;

export type GrupoPiloto = "A" | "B";

/** Handoff reason of the B flow: read by the team notice and by the A×B indicators. */
export const MOTIVO_PILOTO_B = "piloto_b_catalogo";
/** Part of every B opening: identifies a B conversation from its history alone. */
export const MARCA_ABERTURA_PILOTO_B = "Que bom ter você aqui na MiMo!";

/** Stable split by the lead's phone (FNV-1a over the digits): half of the leads in each group. */
export function grupoTelefonePilotoAB(telefone: string): GrupoPiloto {
  let h = 0x811c9dc5;
  for (const c of telefone.replace(/\D/g, "")) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % 2 ? "B" : "A";
}

export function pilotoABAtivo(agora: Date | number = Date.now()) {
  const t = typeof agora === "number" ? agora : agora.getTime();
  return t >= PILOTO_AB.inicio && t < PILOTO_AB.fim;
}

/** The group of a conversation that starts at `agora`: always A outside the pilot window. */
export function grupoPilotoAgente(telefone: string, agora: Date | number = Date.now()): GrupoPiloto {
  return pilotoABAtivo(agora) ? grupoTelefonePilotoAB(telefone) : "A";
}

/** "bom dia" / "boa tarde" / "boa noite" by the hour in Brasília. */
export function saudacaoPilotoB(agora: Date | number = Date.now()) {
  const hora = Number(new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hourCycle: "h23", timeZone: "America/Sao_Paulo" })
    .format(typeof agora === "number" ? new Date(agora) : agora));
  return hora < 12 ? "bom dia" : hora < 18 ? "boa tarde" : "boa noite";
}

const primeiroNome = (nome?: string) => {
  const p = nome?.trim().split(/\s+/)[0];
  return p && /^[\p{L}\p{M}][\p{L}\p{M}'’.-]{0,39}$/u.test(p) ? p : "";
};
const comNome = (inicio: string, nome?: string) => (primeiroNome(nome) ? `${inicio}, ${primeiroNome(nome)}!` : `${inicio}!`);

/** It ends with the usual name question, so every reader of the name keeps working. */
export const aberturaPilotoB = (agora: Date | number = Date.now(), resposta?: string) =>
  `Olá, ${saudacaoPilotoB(agora)}! Tudo bem? ${MARCA_ABERTURA_PILOTO_B} Somos uma marca especializada em alimentação infantil nutritiva, saudável e cheia de sabor.` +
  (resposta ? ` ${resposta}\n\n` : " ") + PERGUNTA_NOME_AGENTE;
export const ofertaCatalogoPilotoB = (nome?: string) =>
  `${comNome("Prazer", nome)} A MiMo nasceu para transformar a alimentação infantil, e temos excelentes oportunidades comerciais para o seu negócio. ${PERGUNTA_CATALOGO_PILOTO_B}`;
export const legendaCatalogoPilotoB = (nome?: string) =>
  `${comNome("Perfeito", nome)} Segue nosso catálogo. Temos muitas novidades e condições comerciais especiais. ${TRANSICAO_PILOTO_B}`;
/** After "Sim": the profile question, which then follows the A flow (see entregaPilotoB for the way back). */
export const qualificacaoPilotoB = (nome?: string) =>
  `${comNome("Perfeito", nome)} ${MARCA_QUALIFICACAO_PILOTO_B}são três perguntas rápidas. ${PERGUNTA_ASSUNTO_AGENTE}`;
/** The lead went silent during the questions: the promised catalog goes out anyway. */
export const legendaSilencioPilotoB = (nome?: string) =>
  `${comNome("Olá", nome)} Para não te deixar esperando, segue nosso catálogo. Temos muitas novidades e condições comerciais especiais. ${TRANSICAO_PILOTO_B}`;
/** Without an active catalog the lead still goes to the consultant (no other handoff questions). */
export const transicaoSemCatalogoPilotoB = (nome?: string) => `${comNome("Perfeito", nome)} ${TRANSICAO_PILOTO_B}`;
export const RECUSA_PILOTO_B = `Sem problemas! ${PERGUNTA_ASSUNTO_AGENTE}`;

const normal = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const recusa = /^(?:nao|n|agora nao|nao quero|nao precisa|nao obrigad[oa]|depois|mais tarde|outra hora|dispenso|sem interesse)\b/;

/** True when the reply to the catalog offer declines it. */
export function recusaCatalogoPilotoB(texto: string) {
  const t = normal(texto).replace(/[!.,]+$/, "");
  return t === normal(RECUSA_CATALOGO_PILOTO_B) || recusa.test(t);
}

const resposta = (texto: string, dados: DadosAgente, extra: Partial<ResultadoAgente> = {}): ResultadoAgente => ({
  resposta: texto, dados, estado: "agente", encaminhar: false, motivo: "", resumo: "", ...extra,
});
/** Approved answer to an actual question in the lead's message, if any (same rule as the A sequence). */
const respostaDuvida = (bloco: string) =>
  bloco.includes("?") ? respostaAprovadaAgente(bloco) ?? respostaProdutoAgente(bloco, 300) : null;

/**
 * The B flow's next reply, or null when the conversation is not (or no longer) in it. It runs before the
 * A sequence. Leaving cases are the same as the A sequence's (opt-out, request for a person, support,
 * sponsorship, refusal, another company's advertising): those keep their own rules.
 * A catalog refusal goes back to the A flow with the profile buttons.
 */
export function pilotoBAgente(
  mensagens: MensagemAgente[],
  salvos: DadosAgente,
  telefone: string,
  agora: Date | number = Date.now(),
  /** Forces the group of a new conversation (simulator). */
  grupo: GrupoPiloto = grupoPilotoAgente(telefone, agora),
): ResultadoAgente | null {
  if (mensagens.at(-1)?.role !== "user") return null;
  const respostas = mensagens.filter((m) => m.role === "assistant" && !lembreteAgente(m.content));
  if (respostas.length > 2) return null;
  if (respostas.length === 0 && grupo !== "B") return null;
  if (respostas.length > 0 && !respostas[0].content.includes(MARCA_ABERTURA_PILOTO_B)) return null;
  const bloco = ultimoBlocoAgente(mensagens);
  if (["parar", "atendimento_humano", "patrocinio"].includes(motivoObrigatorioAgente(bloco) ?? "")) return null;
  if (assuntoAtendimentoAgente(bloco) === "suporte") return null;
  if (encerramentoRevendaAgente(mensagens, salvos) || ofertaDeTerceirosAgente(mensagens)) return null;
  const dados = memoriaClienteAgente(mensagens, salvos);
  const duvida = respostaDuvida(bloco);
  if (respostas.length === 0) return resposta(aberturaPilotoB(agora, duvida ?? undefined), dados);
  if (respostas.length === 1) {
    if (!respostas[0].content.trim().endsWith(PERGUNTA_NOME_AGENTE)) return null;
    const oferta = ofertaCatalogoPilotoB(dados.nome?.valor);
    return resposta(duvida ? `${duvida}\n\n${oferta}` : oferta, dados);
  }
  if (!respostas[1].content.trim().endsWith(PERGUNTA_CATALOGO_PILOTO_B)) return null;
  if (recusaCatalogoPilotoB(bloco)) return resposta(RECUSA_PILOTO_B, dados);
  // Any other reply (yes, a question, a comment) goes on: the qualification, or the catalog when the resale
  // form already brought everything.
  if (qualificadoPilotoB(dados)) return passagemPilotoB(legendaCatalogoPilotoB(dados.nome?.valor), dados, duvida ?? "");
  const pergunta = qualificacaoPilotoB(dados.nome?.valor);
  return resposta(duvida ? `${duvida}\n\n${pergunta}` : pergunta, dados);
}

/** Reseller or distributor with state and branch: what the consultant needs before approaching. */
const qualificadoPilotoB = (dados: DadosAgente) =>
  !!dados.revenda && !faltantesEncaminhamentoAgente(dados).some((campo) => campo !== "nome");
const passagemPilotoB = (legenda: string, dados: DadosAgente, antes = "", resumo = "") =>
  resposta(antes ? `${antes}\n\n${legenda}` : legenda, dados, {
    estado: "humano", encaminhar: true, motivo: MOTIVO_PILOTO_B, materialSolicitado: "catalogo", resumo,
  });

/** The B lead accepted the catalog, is answering the questions and has not received it yet. */
export function qualificandoPilotoB(mensagens: MensagemAgente[]) {
  const enviadas = mensagens.filter((m) => m.role === "assistant").map((m) => m.content);
  return enviadas.some((t) => t.includes(MARCA_ABERTURA_PILOTO_B)) && enviadas.some(qualificacaoPilotoBNoTexto) &&
    !enviadas.some(transicaoPilotoBNoTexto);
}

/** A handoffs that, in B, mean the consultant takes over: the promised catalog goes with them. */
const PASSAGENS_COMERCIAIS = new Set([
  "pre_qualificacao_pendente_revisao", "condicao_comercial", "preco_produto_pendente", "boleto_comercial",
  "catalogo_comercial", "duvida_produto", "atendimento_humano", "promessa_encaminhamento", "limite_de_uso",
]);

/**
 * During the B qualification the A flow asks and reads every answer. This turns its reply into the B ending
 * as soon as profile, state and branch are known (in place of the minimum question, never asked in B) or when
 * it would hand the lead to the team for a commercial reason. Any other reply goes out unchanged: next
 * question, own use, representative, influencer, support, opt-out.
 */
export function entregaPilotoB(mensagens: MensagemAgente[], r: ResultadoAgente): ResultadoAgente {
  if (!qualificandoPilotoB(mensagens) || objetivoConsumoAgente(mensagens)) return r;
  const legenda = legendaCatalogoPilotoB(r.dados.nome?.valor);
  // Also when the A flow holds the handoff to collect data ("Para encaminhar seu atendimento, preciso de...": estado
  // "agente", reason kept): in B the consultant answers right away and the team notice lists what is missing.
  if (PASSAGENS_COMERCIAIS.has(r.motivo)) return passagemPilotoB(legenda, r.dados, "", r.resumo);
  if (r.estado !== "agente" || !qualificadoPilotoB(r.dados)) return r;
  if (r.materialSolicitado) return passagemPilotoB(legenda, r.dados, "", r.resumo);
  // An answer given before the minimum question is kept; the question itself is dropped.
  const texto = r.resposta.trim();
  const minimo = perguntaMinimoNoTextoAgente(texto);
  if (!minimo && texto.endsWith("?")) return r;
  const antes = minimo ? texto.slice(0, -minimo.pergunta.length).trim() : texto;
  return passagemPilotoB(legenda, r.dados, antes.length + legenda.length + 2 <= 800 ? antes : "", r.resumo);
}

/** First silence reminder during the B qualification: the catalog and the consultant instead of the question. */
export function silencioPilotoB(mensagens: MensagemAgente[], dados: DadosAgente, resumo = ""): ResultadoAgente | null {
  if (!qualificandoPilotoB(mensagens) || objetivoConsumoAgente(mensagens)) return null;
  return passagemPilotoB(legendaSilencioPilotoB(dados.nome?.valor), dados, "", resumo);
}

const FUSO = "America/Sao_Paulo";
const partesBrasilia = (t: number) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: FUSO, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { dia: p.weekday as string, hora: Number(p.hour), minuto: Number(p.minute) };
};
/** Business hours of the pilot's 5-minute rule: Monday to Friday, 08:00 to 18:00 in Brasília. */
export function horarioComercialPilotoAB(t: number) {
  const { dia, hora } = partesBrasilia(t);
  return !["Sat", "Sun"].includes(dia) && hora >= 8 && hora < 18;
}
/** Where the consultant finds the script: the step strip above the message box (see passosFeitosPilotoB). */
const ONDE_COMECAR = "Abra a Ficha e clique em Passo 1 · Apresentação.";
/** First line of the team notice of a B handoff sent at `enviadoEm`. */
export function avisoPilotoB(enviadoEm: number) {
  if (!horarioComercialPilotoAB(enviadoEm))
    return `*⏱️ PILOTO B · catálogo enviado fora do horário comercial: abordar no início do próximo expediente, sem esperar resposta do cliente. ${ONDE_COMECAR}*`;
  const { hora, minuto } = partesBrasilia(enviadoEm + 5 * 60_000);
  return `*⏱️ PILOTO B · abordar até ${String(hora).padStart(2, "0")}:${String(minuto).padStart(2, "0")} (5 min após o catálogo), sem esperar resposta do cliente. ${ONDE_COMECAR}*`;
}
