export const PERGUNTA_ASSUNTO_AGENTE = "O que melhor descreve você?";
/** Text of the agent's follow-up button message carrying options 4+ (see uazSendMenu). */
export const TEXTO_MAIS_OPCOES = "Ou escolha uma destas:";
/** Opening of the profile menu sent again after "apertei errado" (mimo-agente-escolhas.ts). */
export const REINICIO_PERFIL_AGENTE = "Sem problemas! Vamos de novo.";
// The flow texts below are edited by the management in the knowledge vault. Each is a plain literal (one per
// text) and, when one changes, its previous wording goes to TEXTOS_ANTERIORES_AGENTE (mimo-agente-historico.ts)
// so conversations in progress are still read.
export const PERGUNTA_NOME_AGENTE = "Como você se chama?";
/** Greeting of the first reply (owner 10/12/2026): the agent introduces itself as MiMo's customer service. */
export const SAUDACAO_ABERTURA_AGENTE = "Olá! Aqui é o atendimento da MiMo.";
/** First reply to a new lead (owner 21/12/2026, after the analysis of 1,955 conversations: the 14 sales came from
 * leads who said their business first; the name filtered nothing): the greeting, then the profile menu. It ends
 * with PERGUNTA_ASSUNTO_AGENTE, so the menu goes with its options. Conversations opened before with the name
 * question ("Olá! Aqui é o atendimento da MiMo. Como você se chama?") still get the menu after the name. Asked
 * directly, it still says it is a virtual assistant (prompt rule). */
export const ABERTURA_AGENTE = `${SAUDACAO_ABERTURA_AGENTE} ${PERGUNTA_ASSUNTO_AGENTE}`;
/** Pilot B (16 to 18/12/2026, mimo-agente-piloto-ab.ts): the bot offers the catalog right after the name. */
export const PERGUNTA_CATALOGO_PILOTO_B = "Posso te apresentar nosso catálogo de produtos e lançamentos?";
export const RECUSA_CATALOGO_PILOTO_B = "Agora não";
/** Last sentence of the catalog caption: identifies the B handoff in the sent messages. */
export const TRANSICAO_PILOTO_B = "Nosso consultor comercial, Matheus, dará continuidade ao seu atendimento.";
/** Opens the B qualification (after "Sim" to the catalog): identifies, from the history alone, a B conversation
 * still owed its catalog. No "catálogo" in it: the A rules would read that word as an offer. */
export const MARCA_QUALIFICACAO_PILOTO_B = "Antes de enviar, ";
/** True for the sent message that opened the B qualification. */
export function qualificacaoPilotoBNoTexto(texto: string | null | undefined) {
  return !!texto && texto.includes(MARCA_QUALIFICACAO_PILOTO_B);
}
/** True for the sent message that hands a B lead to the consultant (team notice, indicators, chat steps). */
export function transicaoPilotoBNoTexto(texto: string | null | undefined) {
  return !!texto && texto.includes(TRANSICAO_PILOTO_B);
}
export const PERGUNTA_UF_REVENDA_AGENTE = "Em qual estado você pretende revender?";
/** Resale minimum (owner 21/12/2026): R$ 800,00 in every state, unless the reviewed commercial policy
 * says otherwise. The amount is part of the text, so any amount asked
 * before (R$ 1.500,00 in early December, R$ 1.000,00 in November and from 10 to 21/12) is still read back from the history. */
export const MODELO_PERGUNTA_MINIMO_AGENTE = "Nosso pedido mínimo para revender é de {valor}. Você concorda com esse valor?";
/** Asked once, in other words, after an unclear reply to the minimum question; never a third time. */
export const MODELO_PERGUNTA_MINIMO_REFORMULADA_AGENTE =
  "Só para confirmar: na revenda, o pedido mínimo é de {valor}. Você aceita esse valor para seguir com a revenda?";
export const perguntaMinimoRevendaAgente = (valor: string) => MODELO_PERGUNTA_MINIMO_AGENTE.replace("{valor}", valor);
export const perguntaMinimoReformuladaAgente = (valor: string) =>
  MODELO_PERGUNTA_MINIMO_REFORMULADA_AGENTE.replace("{valor}", valor);
/** The minimum questions as asked with the default policy (R$ 800,00 in every state since 21/12/2026). */
export const PERGUNTA_MINIMO_REVENDA_AGENTE = perguntaMinimoRevendaAgente("R$ 800,00");
export const PERGUNTA_MINIMO_REFORMULADA_AGENTE = perguntaMinimoReformuladaAgente("R$ 800,00");
export const PERGUNTA_MINIMO_REVENDA_SC_AGENTE = PERGUNTA_MINIMO_REVENDA_AGENTE;
/** Asked from 02 to 10/12/2026 (R$ 1.500,00): conversations in progress may still end with them. */
export const PERGUNTA_MINIMO_REVENDA_LEGADO_AGENTE = perguntaMinimoRevendaAgente("R$ 1.500,00");
export const PERGUNTA_MINIMO_REFORMULADA_LEGADO_AGENTE = perguntaMinimoReformuladaAgente("R$ 1.500,00");
const VALOR_MINIMO = String.raw`R\$ \d{1,3}(?:\.\d{3})*,\d{2}`;
/** The minimum question read back from a model: its fixed parts around the amount, at the end of the text. */
const perguntaMinimoRe = (modelo: string) => {
  const [inicio, fim] = modelo.split("{valor}").map((parte) => parte.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`${inicio}(${VALOR_MINIMO})${fim}$`);
};
const PERGUNTA_MINIMO_ORIGINAL_RE = perguntaMinimoRe(MODELO_PERGUNTA_MINIMO_AGENTE);
const PERGUNTA_MINIMO_REFORMULADA_RE = perguntaMinimoRe(MODELO_PERGUNTA_MINIMO_REFORMULADA_AGENTE);
/** The minimum question `texto` ends with: its amount and whether it is the rephrased one. */
export function perguntaMinimoNoTextoAgente(texto: string): { valor: string; reformulada: boolean; pergunta: string } | null {
  const t = texto.trim();
  const original = PERGUNTA_MINIMO_ORIGINAL_RE.exec(t);
  if (original) return { valor: original[1], reformulada: false, pergunta: original[0] };
  const reformulada = PERGUNTA_MINIMO_REFORMULADA_RE.exec(t);
  return reformulada ? { valor: reformulada[1], reformulada: true, pergunta: reformulada[0] } : null;
}
/** "R$ 1.000,00" from integer cents, with plain spaces (Intl uses a no-break space). */
export function formatarValorMinimoAgente(centavos: number) {
  const [inteiro, decimal] = (centavos / 100).toFixed(2).split(".");
  return `R$ ${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${decimal}`;
}
/** Owner's decision 09/12/2026, withdrawn 10/12/2026 with the new minimums: no longer offered, but a
 * conversation that already received it keeps reading the answer. */
export const PERGUNTA_MINIMO_REDUZIDO_AGENTE =
  "Também temos pedidos a partir de R$ 800,00, com pagamento no cartão ou Pix. Esse formato funciona para você?";
export const PERGUNTA_UF_DISTRIBUICAO_AGENTE = "Em qual estado você pretende distribuir?";
export const PERGUNTA_REVENDA_AGENTE = "Você tem interesse em revender os produtos da MiMo?";
export const PERGUNTA_RAMO_AGENTE = "Qual é o seu ramo de atuação?";
/** Distributors already said what they are; asking with resale niche buttons made leads
 * pick the wrong option. Free-text question, still recognized as the branch question. */
export const PERGUNTA_RAMO_DISTRIBUICAO_AGENTE = "Qual é o ramo de atuação da sua distribuidora?";
/** Asked once when the lead answers the branch question with a job ("Eu sou operadora de maquina", real case
 * 14/12/2026): the job says nothing about where the products will be sold. */
export const PERGUNTA_NEGOCIO_AGENTE = "Você já tem um negócio ou vai revender por conta própria?";
export const REVENDE_POR_CONTA_PROPRIA_AGENTE = "Revendo por conta própria";
/** Answer of the "Ainda não vendo" button: nothing sold today is outside the profile (owner 21/12/2026). */
export const AINDA_NAO_VENDO_AGENTE = "Ainda não vendo nada";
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
const outro = { id: "mimo_outro_assunto", rotulo: OUTRO_ASSUNTO_AGENTE };
const influencia = { id: "mimo_influencia", rotulo: "Sou influenciador(a)", resposta: "Quero parceria como influenciador" };
const representacao = { id: "mimo_representacao", rotulo: "Representante", resposta: "Quero ser representante" };
/** Answer of the "Fornecedor(a)" option: gets the existing supplier reply (propostaFornecedorAgente). */
export const FORNECEDOR_AGENTE = "Sou fornecedor";
/** Resale with a business (owner 21/12/2026): the answer says the branch too ("Tenho um mercado..."), read by
 * the free-sentence branch reader, so only the missing name and state are asked. "Outro negócio" asks the branch. */
const revendaComNegocio = [
  { id: "mimo_perfil_emporio", rotulo: "Empório/naturais", resposta: "Tenho um empório ou loja de produtos naturais e quero revender" },
  { id: "mimo_perfil_mercado", rotulo: "Mercado", resposta: "Tenho um mercado e quero revender" },
  { id: "mimo_perfil_farmacia", rotulo: "Farmácia/suplementos", resposta: "Tenho uma farmácia ou loja de suplementos e quero revender" },
  { id: "mimo_perfil_outro_negocio", rotulo: "Outro negócio", resposta: "Tenho outro negócio e quero revender" },
];
/** Options of the profile menu sent before 21/12/2026: still recognized in conversations under way. */
const perfilAnterior = [
  { ...revenda, rotulo: "Revendedor(a)", resposta: revenda.rotulo },
  { ...influencia, rotulo: "Influenciador(a)" },
  { id: "mimo_consumo", rotulo: "Consumidor(a) final", resposta: "Consumo próprio" },
];
const opcoesMinimo = [
  { id: "mimo_minimo_sim", rotulo: "Sim", resposta: "Sim, concordo" },
  { id: "mimo_minimo_nao", rotulo: "Não", resposta: "Não concordo" },
];
export const PERGUNTA_META_AGENTE = "O que você procura na MiMo?";

const menus: { pergunta: string; opcoes: { id: string; rotulo: string; resposta?: string }[] }[] = [
  // The minimum questions carry their amount, so menuFinal reads them by pattern (perguntaMinimoNoTextoAgente).
  { pergunta: PERGUNTA_MINIMO_REDUZIDO_AGENTE, opcoes: opcoesMinimo },
  { pergunta: PERGUNTA_CATALOGO_PILOTO_B, opcoes: [
    { id: "mimo_piloto_catalogo_sim", rotulo: "Sim, pode enviar" },
    { id: "mimo_piloto_catalogo_nao", rotulo: RECUSA_CATALOGO_PILOTO_B },
  ] },
  { pergunta: PERGUNTA_META_AGENTE, opcoes: [
    // Was "Falar com consultor": representatives tapped it and reached the sales team (owner 18/12/2026).
    { id: "mimo_meta_consultor", rotulo: "Quero revender" },
    { id: "mimo_representacao", rotulo: "Representante", resposta: "Quero ser representante" },
    { id: "mimo_meta_duvida", rotulo: "Tirar uma dúvida" },
  ] },
  // Owner 21/12/2026: the first question. Only resale with a business and distributors are qualified; the
  // others leave at once with their destination (form, site, existing reply). One list message (9 options).
  { pergunta: PERGUNTA_ASSUNTO_AGENTE, opcoes: [
    ...revendaComNegocio,
    distribuir,
    representacao,
    { id: "mimo_consumo", rotulo: "Comprar para mim", resposta: "Consumo próprio" },
    { ...influencia, rotulo: "Parceria/influência" },
    { id: "mimo_fornecedor", rotulo: "Fornecedor(a)", resposta: FORNECEDOR_AGENTE },
  ] },
  { pergunta: PERGUNTA_REVENDA_AGENTE, opcoes: [revenda, outro] },
  { pergunta: PERGUNTA_RAMO_AGENTE, opcoes: [
    { id: "mimo_emporio", rotulo: "Empório" },
    { id: "mimo_mercado", rotulo: "Mercado" },
    { id: "mimo_padaria", rotulo: "Padaria" },
    { id: "mimo_farmacia", rotulo: "Farmácia" },
    // Individuals who resell on their own (owner 10/12/2026); the reply is their branch, in plain words.
    { id: "mimo_ramo_pessoa_fisica", rotulo: "Pessoa física", resposta: REVENDE_POR_CONTA_PROPRIA_AGENTE },
    // Leads outside the four branches; the agent then asks what they sell (escolheuOutroRamoAgente).
    { id: "mimo_ramo_outro", rotulo: "Outro", resposta: "Outro ramo" },
  ] },
  { pergunta: PERGUNTA_NEGOCIO_AGENTE, opcoes: [
    { id: "mimo_negocio_proprio", rotulo: "Já tenho um negócio" },
    { id: "mimo_conta_propria", rotulo: "Por conta própria", resposta: REVENDE_POR_CONTA_PROPRIA_AGENTE },
    { id: "mimo_sem_negocio", rotulo: "Ainda não vendo", resposta: AINDA_NAO_VENDO_AGENTE },
  ] },
  { pergunta: PERGUNTA_MARKETING_AGENTE, opcoes: [influencia, outro] },
  { pergunta: PERGUNTA_MARKETING_LEMBRETE_AGENTE, opcoes: [influencia, outro] },
  { pergunta: PERGUNTA_PARCERIA_AGENTE, opcoes: [influencia, outro] },
];

const respostas = new Map([...menus, { opcoes: opcoesMinimo }, { opcoes: perfilAnterior }].flatMap(({ opcoes }) =>
  opcoes.map(opcao => [opcao.id, opcao.resposta ?? opcao.rotulo] as const),
));

export function textoOpcaoAgente(id: unknown) {
  return typeof id === "string" ? respostas.get(id) : undefined;
}

/** The button menu whose question `texto` ends with, if any. */
function menuFinal(texto: string) {
  const t = texto.trim();
  const fixo = menus.find(({ pergunta }) => t.endsWith(pergunta));
  if (fixo) return fixo;
  const minimo = perguntaMinimoNoTextoAgente(t);
  return minimo ? { pergunta: minimo.pergunta, opcoes: opcoesMinimo } : undefined;
}

/** The button question `texto` ends with, if any (the text the buttons answer). */
export function perguntaMenuFinalAgente(texto: string) {
  return menuFinal(texto)?.pergunta;
}

/** Button labels of the menu question `pergunta` ends with (reminders quote them as text). */
export function rotulosPerguntaAgente(pergunta: string) {
  return menuFinal(pergunta)?.opcoes.map(({ rotulo }) => rotulo);
}

export function opcoesPerguntaAgente(texto: string) {
  return menuFinal(texto)?.opcoes
    .map(({ rotulo, id }) => `${rotulo}|${id}`);
}


const normalizarEscolha = (texto: string) => texto.trim().replace(/[!.]+$/, "").toLowerCase();
const respondeOpcao = (opcao: { rotulo: string; resposta?: string }, texto: string) =>
  normalizarEscolha(opcao.resposta ?? opcao.rotulo) === normalizarEscolha(texto);
const menuPerfil = menus.find(({ pergunta }) => pergunta === PERGUNTA_ASSUNTO_AGENTE)!;

/** Button label of the profile-menu option this exact answer selects, if any (also the options sent before). */
export function escolhaPerfilAgente(texto: string) {
  return [...menuPerfil.opcoes, ...perfilAnterior].find((opcao) => respondeOpcao(opcao, texto))?.rotulo;
}
const semAcentoAgente = (texto: string) => normalizarEscolha(texto).normalize("NFD").replace(/\p{M}/gu, "").replace("(a)", "");
/** The button's own answer for an option the lead typed, whole or one side of it: "Mercado", "farmácia", "fornecedora".
 * The reminder asks for it in writing. */
export function opcaoPerfilDigitadaAgente(texto: string) {
  const t = semAcentoAgente(texto);
  if (/^(?:loja|lojista|(?:re)?vendedora?|revender|revenda)$/.test(t)) return "Quero revender";
  if (/^(?:loja de )?(?:produtos naturais|suplementos)$/.test(t)) return revendaComNegocio[t.endsWith("suplementos") ? 2 : 0].resposta;
  return menuPerfil.opcoes.find(({ rotulo }) => {
    const r = semAcentoAgente(rotulo);
    return [r, ...r.split("/"), ...(rotulo.includes("(a)") ? [`${r}a`] : [])].includes(t);
  })?.resposta;
}
/** Profile-menu labels that mean resale or distribution (a business), now and before 21/12/2026. */
const ROTULOS_REVENDA_PERFIL = new Set([...revendaComNegocio.map((o) => o.rotulo), distribuir.rotulo, perfilAnterior[0].rotulo]);
export const rotuloRevendaPerfilAgente = (rotulo: string) => ROTULOS_REVENDA_PERFIL.has(rotulo);
/** True when the text is the answer of a resale option of the profile menu. */
export function escolhaRevendaPerfilAgente(texto: string) {
  const rotulo = escolhaPerfilAgente(texto.trim());
  return !!rotulo && rotuloRevendaPerfilAgente(rotulo);
}

/** True when the text answers the buttons of another menu (not the profile one) ending `pergunta`. */
export function respondeOutroMenuAgente(pergunta: string, texto: string) {
  const menu = menuFinal(pergunta);
  return !!menu && menu !== menuPerfil && menu.opcoes.some((opcao) => respondeOpcao(opcao, texto));
}
