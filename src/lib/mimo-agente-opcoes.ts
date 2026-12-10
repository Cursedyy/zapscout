export const PERGUNTA_ASSUNTO_AGENTE = "O que melhor descreve você?";
/** Text of the agent's follow-up button message carrying options 4+ (see uazSendMenu). */
export const TEXTO_MAIS_OPCOES = "Ou escolha uma destas:";
/** Opening of the profile menu sent again after "apertei errado" (mimo-agente-escolhas.ts). */
export const REINICIO_PERFIL_AGENTE = "Sem problemas! Vamos de novo.";
export const PERGUNTA_NOME_AGENTE = "Como você se chama?";
/** First reply to a new lead (owner 10/12/2026): a greeting that says who is talking, then the name question.
 * It still ends with PERGUNTA_NOME_AGENTE, so every reader of the name question keeps working. */
export const ABERTURA_AGENTE = `Olá! Sou a assistente virtual da MiMo e vou te ajudar com a revenda. ${PERGUNTA_NOME_AGENTE}`;
export const PERGUNTA_MINIMO_REVENDA_AGENTE = "Nosso pedido mínimo para revender é de R$ 1.500,00. Você concorda com esse valor?";
/** Asked once, in other words, after an unclear reply to the minimum question; never a third time. */
export const PERGUNTA_MINIMO_REFORMULADA_AGENTE = "Só para confirmar: na revenda, o pedido mínimo é de R$ 1.500,00. Você aceita esse valor para seguir com a revenda?";
/** Pre-Dec/2026 texts (R$ 1.000,00): conversations in progress may still end with them, so they stay recognized. */
export const PERGUNTA_MINIMO_REVENDA_LEGADO_AGENTE = "Nosso pedido mínimo para revender é de R$ 1.000,00. Você concorda com esse valor?";
export const PERGUNTA_MINIMO_REFORMULADA_LEGADO_AGENTE = "Só para confirmar: na revenda, o pedido mínimo é de R$ 1.000,00. Você aceita esse valor para seguir com a revenda?";
/** Owner's decision 09/12/2026: offered once to whoever declines the minimum. */
export const PERGUNTA_MINIMO_REDUZIDO_AGENTE =
  "Também temos pedidos a partir de R$ 800,00, com pagamento no cartão ou Pix. Esse formato funciona para você?";
export const PERGUNTA_UF_DISTRIBUICAO_AGENTE = "Em qual estado você pretende distribuir?";
export const PERGUNTA_REVENDA_AGENTE = "Você tem interesse em revender os produtos da MiMo?";
export const PERGUNTA_RAMO_AGENTE = "Qual é o seu ramo de atuação?";
/** Distributors already said what they are; asking with resale niche buttons made leads
 * pick the wrong option. Free-text question, still recognized as the branch question. */
export const PERGUNTA_RAMO_DISTRIBUICAO_AGENTE = "Qual é o ramo de atuação da sua distribuidora?";
export const PERGUNTA_MARKETING_AGENTE =
  "Claro! Seu contato com o marketing é sobre parceria como influenciador(a) ou sobre outro assunto?";
export const PERGUNTA_PARCERIA_AGENTE =
  "Entendi que você quer saber sobre parceria com a MiMo. Você pensa em divulgar a marca ou tem outro formato em mente?";
/** The marketing question as repeated by a follow-up reminder (without the opening "Claro!"). */
export const PERGUNTA_MARKETING_LEMBRETE_AGENTE =
  "Seu contato com o marketing é sobre parceria como influenciador(a) ou sobre outro assunto?";
export const OUTRO_ASSUNTO_AGENTE = "Outro assunto";
// Internal answer texts stay stable ("Quero revender", "Quero distribuir"...) so the agent rules keep
// working; only the button labels describe who the lead is. WhatsApp caps button titles at 20 chars.
const distribuir = { id: "mimo_quero_distribuir", rotulo: "Distribuidor(a)", resposta: "Quero distribuir" };

/** "Quero ser distribuidor MiMo no Sul", "quero distribuir no Sudeste", "Quero a tabela de distribuidor":
 * the ready-made openings of the distributor ads already say what the lead is. */
const declaraDistribuicao =
  /\b(?:quero|queria|gostaria de|pretendo|tenho interesse em)\b[^.!?\n]{0,45}\b(?:ser (?:um |uma |o |a )?distribuidora?|distribuir|tabela (?:de |para |do |da )?distribuidor(?:a|es)?)\b/;
const negaDistribuicao = /\bnao\b[^.!?\n]{0,25}\b(?:quero|queria|gostaria|pretendo|tenho interesse)\b/;

export function querDistribuirAgente(texto: string) {
  if (texto.trim().replace(/[!.]+$/, "").toLowerCase() === distribuir.resposta.toLowerCase()) return true;
  const t = texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return t.length <= 200 && declaraDistribuicao.test(t) && !negaDistribuicao.test(t);
}

const revenda = { id: "mimo_revenda", rotulo: "Quero revender" };
const revendedor = { ...revenda, rotulo: "Revendedor(a)", resposta: revenda.rotulo };
const outro = { id: "mimo_outro_assunto", rotulo: OUTRO_ASSUNTO_AGENTE };
const influencia = { id: "mimo_influencia", rotulo: "Sou influenciador(a)", resposta: "Quero parceria como influenciador" };
const opcoesMinimo = [
  { id: "mimo_minimo_sim", rotulo: "Sim", resposta: "Sim, concordo" },
  { id: "mimo_minimo_nao", rotulo: "Não", resposta: "Não concordo" },
];
const menus: { pergunta: string; opcoes: { id: string; rotulo: string; resposta?: string }[] }[] = [
  { pergunta: PERGUNTA_MINIMO_REVENDA_AGENTE, opcoes: opcoesMinimo },
  { pergunta: PERGUNTA_MINIMO_REFORMULADA_AGENTE, opcoes: opcoesMinimo },
  { pergunta: PERGUNTA_MINIMO_REVENDA_LEGADO_AGENTE, opcoes: opcoesMinimo },
  { pergunta: PERGUNTA_MINIMO_REFORMULADA_LEGADO_AGENTE, opcoes: opcoesMinimo },
  { pergunta: PERGUNTA_MINIMO_REDUZIDO_AGENTE, opcoes: opcoesMinimo },
  { pergunta: PERGUNTA_ASSUNTO_AGENTE, opcoes: [
    revendedor,
    distribuir,
    { id: "mimo_representacao", rotulo: "Representante", resposta: "Quero ser representante" },
    { ...influencia, rotulo: "Influenciador(a)" },
    { id: "mimo_consumo", rotulo: "Consumidor(a) final", resposta: "Consumo próprio" },
  ] },
  { pergunta: PERGUNTA_REVENDA_AGENTE, opcoes: [revenda, outro] },
  { pergunta: PERGUNTA_RAMO_AGENTE, opcoes: [
    { id: "mimo_emporio", rotulo: "Empório" },
    { id: "mimo_mercado", rotulo: "Mercado" },
    { id: "mimo_padaria", rotulo: "Padaria" },
    { id: "mimo_farmacia", rotulo: "Farmácia" },
    // Individuals who resell on their own (owner 10/12/2026); the reply is their branch, in plain words.
    { id: "mimo_ramo_pessoa_fisica", rotulo: "Pessoa física", resposta: "Revendo por conta própria" },
    // Leads outside the four branches; the agent then asks what they sell (escolheuOutroRamoAgente).
    { id: "mimo_ramo_outro", rotulo: "Outro", resposta: "Outro ramo" },
  ] },
  { pergunta: PERGUNTA_MARKETING_AGENTE, opcoes: [influencia, outro] },
  { pergunta: PERGUNTA_MARKETING_LEMBRETE_AGENTE, opcoes: [influencia, outro] },
  { pergunta: PERGUNTA_PARCERIA_AGENTE, opcoes: [influencia, outro] },
];

const respostas = new Map(menus.flatMap(({ opcoes }) =>
  opcoes.map(opcao => [opcao.id, opcao.resposta ?? opcao.rotulo] as const),
));

export function textoOpcaoAgente(id: unknown) {
  return typeof id === "string" ? respostas.get(id) : undefined;
}

/** The button question `texto` ends with, if any (the text the buttons answer). */
export function perguntaMenuFinalAgente(texto: string) {
  return menus.find(({ pergunta }) => texto.trim().endsWith(pergunta))?.pergunta;
}

/** Button labels of the menu question `pergunta` ends with (reminders quote them as text). */
export function rotulosPerguntaAgente(pergunta: string) {
  return menus.find((m) => pergunta.trim().endsWith(m.pergunta))?.opcoes.map(({ rotulo }) => rotulo);
}

export function opcoesPerguntaAgente(texto: string) {
  return menus.find(({ pergunta }) => texto.endsWith(pergunta))?.opcoes
    .map(({ rotulo, id }) => `${rotulo}|${id}`);
}


const normalizarEscolha = (texto: string) => texto.trim().replace(/[!.]+$/, "").toLowerCase();
const respondeOpcao = (opcao: { rotulo: string; resposta?: string }, texto: string) =>
  normalizarEscolha(opcao.resposta ?? opcao.rotulo) === normalizarEscolha(texto);
const menuPerfil = menus.find(({ pergunta }) => pergunta === PERGUNTA_ASSUNTO_AGENTE)!;

/** Button label of the profile-menu option this exact answer selects, if any. */
export function escolhaPerfilAgente(texto: string) {
  return menuPerfil.opcoes.find((opcao) => respondeOpcao(opcao, texto))?.rotulo;
}

/** True when the text answers the buttons of another menu (not the profile one) ending `pergunta`. */
export function respondeOutroMenuAgente(pergunta: string, texto: string) {
  const menu = menus.find((m) => pergunta.trim().endsWith(m.pergunta));
  return !!menu && menu !== menuPerfil && menu.opcoes.some((opcao) => respondeOpcao(opcao, texto));
}
