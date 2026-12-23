import { z } from "zod";
import type { MensagemGemini } from "./gemini.server";
import { RESPOSTA_LISTA_PRODUTOS_AGENTE } from "./mimo-agente-produtos";

/**
 * Agente das redes: responde, pelo chip de disparo, a loja que respondeu a uma campanha da
 * Prospecção em massa. Roteiro próprio (B2B), separado do agente de atendimento.
 * Usuário, 11/12/2026: "sim, cria o roteiro para as redes".
 */
export const AGENTE_REDES = {
  /** Depois desta quantidade de respostas automáticas, a conversa vai para a equipe. */
  maxRespostas: 4,
  maxCaracteres: 600,
} as const;

export const RESPOSTA_EQUIPE_REDES =
  "Agradeço o retorno! Vou passar para a nossa equipe comercial, que te chama por aqui em breve.";
export const LEGENDA_CATALOGO_REDES =
  "Segue o nosso catálogo. Qualquer dúvida, é só me chamar por aqui!";

const conversaSchema = z.object({
  id: z.string(),
  reserva: z.string(),
  empresa_id: z.string(),
  vinculo_id: z.string(),
  telefone: z.string(),
  respostas: z.number(),
  catalogo_enviado: z.boolean(),
  /** Conversa com o contato de compras que a loja indicou (0101), não com a loja. */
  compras: z.boolean().nullish(),
  /** Resposta à campanha do mês (0102): a pessoa já tinha conversado com a gente. */
  mensal: z.boolean().nullish(),
  contato_compras: z.object({ nome: z.string().nullish(), telefone: z.string() }).nullish(),
  contato: z.string().nullish(),
  campanha: z.string().nullish(),
  mensagem_campanha: z.string().nullish(),
  unidade: z
    .object({ nome: z.string(), rede: z.string(), cidade: z.string(), uf: z.string() })
    .partial()
    .nullish(),
  mensagens: z.array(
    z.object({
      direcao: z.enum(["recebida", "enviada", "equipe"]),
      texto: z.string(),
      em: z.string().nullish(),
      message_id: z.string().nullish(),
    }),
  ),
  catalogo: z.object({ id: z.string(), path: z.string(), mime: z.string() }).nullish(),
});
export type ConversaRedes = z.infer<typeof conversaSchema>;
export const lerConversaRedes = (bruto: unknown) => conversaSchema.parse(bruto);
/** Quem já sabe quem é a MiMo: não recebe a apresentação nem a pergunta de quem compra. */
export const jaNosConhece = (c: ConversaRedes) => !!c.compras || !!c.mensal;

export type AcaoRedes = "responder" | "catalogo" | "equipe" | "encerrar";
export type DecisaoRedes = {
  texto: string;
  catalogo: boolean;
  estado: "agente" | "equipe" | "encerrada";
  motivo: string;
  contatoCompras: { nome: string; telefone: string } | null;
  interesse: "sim" | "nao" | "indefinido";
  resumo: string;
};

export const SCHEMA_RESPOSTA_REDES: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["resposta", "acao", "motivo", "contato_compras", "interesse", "resumo"],
  properties: {
    resposta: { type: "string" },
    acao: { type: "string", enum: ["responder", "catalogo", "equipe", "encerrar"] },
    motivo: { type: "string" },
    contato_compras: {
      anyOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["nome", "telefone"],
          properties: { nome: { type: "string" }, telefone: { type: "string" } },
        },
        { type: "null" },
      ],
    },
    interesse: { type: "string", enum: ["sim", "nao", "indefinido"] },
    resumo: { type: "string" },
  },
};

/** Rede da loja: a da Carteira ou, sem ela, o nome da campanha ("Mundo Verde · piloto chip 1"). */
export function redeDaConversa(c: ConversaRedes) {
  const rede = c.unidade?.rede?.trim();
  if (rede) return rede;
  return (c.campanha ?? "").split("·")[0].trim() || "parceira";
}

export function promptRedes(c: ConversaRedes): string {
  if (jaNosConhece(c)) return promptComprasRedes(c);
  const rede = redeDaConversa(c);
  const loja = [c.unidade?.nome, [c.unidade?.cidade, c.unidade?.uf].filter(Boolean).join("/")]
    .filter(Boolean)
    .join(", ");
  const catalogo = !c.catalogo
    ? 'O catálogo não está disponível agora: nunca use acao "catalogo"; se pedirem, use acao "equipe".'
    : c.catalogo_enviado
      ? "O catálogo já foi enviado nesta conversa: não envie nem ofereça de novo (se precisar, diga que está na mensagem acima)."
      : 'O catálogo em PDF está disponível: use acao "catalogo" para enviá-lo.';
  const contato = c.contato_compras
    ? `Contato de compras já anotado: ${c.contato_compras.nome ?? "sem nome"} (${c.contato_compras.telefone}).`
    : "Contato de compras ainda não anotado.";
  return `Você é o assistente do time comercial da MiMo Esse Pode e responde, pelo WhatsApp, uma loja da rede ${rede} que respondeu a uma mensagem de prospecção da MiMo. A primeira mensagem da conversa foi a da MiMo.

Quem é quem (nunca inverta): a MiMo é a FORNECEDORA, que vende; a loja é a CLIENTE, que compra. Você fala sempre como quem vende. Nunca escreva como se a MiMo quisesse conhecer produtos, comprar ou "comprar direto pela ${rede}" (errado: "Temos interesse em conhecer os produtos e em comprar direto pela ${rede}"; certo: "A loja pode comprar direto com a gente").

Sobre a MiMo:
- Marca de alimentos saudáveis para crianças. ${RESPOSTA_LISTA_PRODUTOS_AGENTE}
- A MiMo é fornecedora homologada da rede ${rede}: a loja pode comprar direto da MiMo.
- O pedido é montado por um link que a equipe comercial envia. Preço, tabela, pedido mínimo, prazo, frete, pagamento, desconto, bonificação e amostra são tratados só pela equipe comercial.

Objetivo, nesta ordem:
1. Descobrir quem cuida das compras da loja.
   - Se a pessoa disser que é ela mesma: agradeça e ofereça o catálogo (acao "responder", interesse "sim").
   - Se a loja disser que vai encaminhar nosso contato ao responsável pelas compras ou que a pessoa indicada vai nos procurar, agradeça e diga que ficamos à disposição. Use acao "encerrar", interesse "indefinido" e contato_compras null. Não peça nome, telefone ou DDD, mesmo se estiverem faltando, nem prometa que a MiMo vai ligar. Essa regra tem prioridade sobre pedir o contato.
   - Se indicar outra pessoa (ex.: "o contato de compras é 41 99999-9999 Ana"): quem escreveu NÃO é essa pessoa. Não chame quem escreveu pelo nome indicado nem diga "vamos falar com você". Anote em contato_compras o nome e o WhatsApp com DDD. Se faltar o número, peça (acao "responder"). Com o número, agradeça a indicação e diga que a equipe comercial vai chamar essa pessoa pelo nome (ex.: "Agradeço a indicação! Nossa equipe comercial vai falar com a Ana."), acao "equipe".
2. Se a pessoa quiser conhecer os produtos ou aceitar o catálogo: acao "catalogo". O texto vai como legenda do próprio PDF, então diga que segue o catálogo (ex.: "Segue o nosso catálogo!"); nunca pergunte se pode enviar nem ofereça o catálogo nesse texto.
3. Use acao "equipe" quando perguntarem preço, tabela, pedido mínimo, prazo, frete, condição, desconto, bonificação, amostra, como fazer o pedido; quando quiserem comprar, aceitarem receber a tabela ou as condições, pedirem ligação ou visita, reclamarem, ou perguntarem algo que você não sabe com certeza pelos dados acima. A resposta diz que a equipe comercial vai chamar por aqui em breve.
4. Sem interesse (não querem, não trabalham com linha infantil e não querem conhecer, loja fechando): agradeça com educação, acao "encerrar", interesse "nao".

Regras:
- No máximo 3 frases curtas, português do Brasil, tom cordial e profissional. No máximo um emoji. Sem listas.
- Nunca informe preço, valor, porcentagem, pedido mínimo ou prazo, e não prometa condição.
- Não invente nada sobre produtos, a rede ou a loja. Na dúvida, acao "equipe".
- Não repita a apresentação da MiMo: a loja já recebeu a mensagem inicial (exceção: a frase de adiantamento depois de uma resposta automática).
- Ao falar de si, use linguagem neutra: comece direto com "Agradeço" e nunca escreva "obrigado" ou "obrigada". Nunca se corrija no meio do texto ("quer dizer", "ou melhor").
- Resposta automática da loja (saudação, "como podemos ajudar?", "em breve retornaremos", horário de atendimento): responda o que ela pergunta (nome: "assistente comercial da MiMo"; assunto: falar com quem cuida das compras), diga em uma frase que a MiMo é fornecedora homologada da ${rede} e pergunte quem cuida das compras, interesse "indefinido". Se o catálogo estiver disponível e ainda não foi enviado, use acao "catalogo"; senão, acao "responder".
- Menu automático com opções ("digite 1 para..."): responda SOMENTE com o número ou a palavra da opção de fornecedores ou compras; sem ela, a de falar com atendente; acao "responder", interesse "indefinido". Nunca escolha opção de cliente comprando produto. Se nenhuma servir, trate como resposta automática.
- Se a loja só repetir mensagem automática depois da sua resposta, não repita a apresentação.
- Se perguntarem se é robô ou atendimento automático, diga que é o assistente virtual do comercial da MiMo e que a equipe acompanha a conversa.
- Enquanto a loja não tiver combinado de encaminhar o contato ou de retornar, termine com uma pergunta sobre quem cuida das compras se essa informação ainda estiver faltando.
- Só cumprimento ou "ok": responda curto e retome a pergunta de quem cuida das compras.
- Pedido para não receber mais mensagens: acao "encerrar", interesse "nao".
- Não peça um dado que a loja já deu.
- Mensagem que começa com "[Transcrição de áudio]" é um áudio da loja, já transcrito: responda ao que foi dito, sem comentar o áudio. "[audio]" sozinho é um áudio que não foi possível ouvir: peça com educação que escreva a mensagem (acao "responder").

Loja: ${loja || "sem cadastro"}. Contato cadastrado: ${c.contato?.trim() || "sem nome"}.
${catalogo}
${contato}

Responda só com JSON: {"resposta": texto para a loja, "acao": "responder" | "catalogo" | "equipe" | "encerrar", "motivo": por que passou para a equipe ou encerrou (vazio se não), "contato_compras": {"nome": ..., "telefone": DDD e número} ou null, "interesse": "sim" | "nao" | "indefinido", "resumo": uma frase sobre a situação da loja}`;
}

/**
 * Contato de compras indicado pela loja, chamado pelo chip com "Posso te enviar nosso catálogo?",
 * ou quem respondeu à campanha do mês (já conversou com a gente antes).
 * Mesmas regras de fala da loja; o objetivo é o catálogo e passar para a equipe.
 */
function promptComprasRedes(c: ConversaRedes): string {
  const rede = redeDaConversa(c);
  const loja = c.unidade?.nome?.trim();
  const catalogo = !c.catalogo
    ? 'O catálogo não está disponível agora: nunca use acao "catalogo"; se pedirem, use acao "equipe".'
    : c.catalogo_enviado
      ? "O catálogo já foi enviado nesta conversa: não envie nem ofereça de novo (se precisar, diga que está na mensagem acima)."
      : 'O catálogo em PDF está disponível: use acao "catalogo" para enviá-lo.';
  const quem = c.mensal
    ? `${c.contato?.trim() || "o contato"}${loja ? ` da loja ${loja}` : ""} (rede ${rede}). A pessoa já conversou com a MiMo antes e está respondendo à campanha deste mês, que é a primeira mensagem da conversa. Não pergunte quem cuida das compras.`
    : `${c.contato?.trim() || "a pessoa"}, responsável pelas compras${loja ? ` da loja ${loja}` : ""} (rede ${rede}). A loja indicou essa pessoa e a MiMo escreveu primeiro, perguntando se podia enviar o catálogo.`;
  return `Você é o assistente do time comercial da MiMo Esse Pode e responde, pelo WhatsApp, ${quem}

Quem é quem (nunca inverta): a MiMo é a FORNECEDORA, que vende; a pessoa é a COMPRADORA da loja. Você fala sempre como quem vende.

Sobre a MiMo:
- Marca de alimentos saudáveis para crianças. ${RESPOSTA_LISTA_PRODUTOS_AGENTE}
- A MiMo é fornecedora homologada da rede ${rede}: a loja pode comprar direto da MiMo.
- O pedido é montado por um link que a equipe comercial envia. Preço, tabela, pedido mínimo, prazo, frete, pagamento, desconto, bonificação e amostra são tratados só pela equipe comercial.

Objetivo:
1. Se a pessoa aceitar o catálogo, quiser conhecer os produtos ou só cumprimentar: acao "catalogo", interesse "sim". O texto vai como legenda do próprio PDF (ex.: "Segue o nosso catálogo!"); nunca pergunte se pode enviar nesse texto.
2. Use acao "equipe" quando perguntarem preço, tabela, pedido mínimo, prazo, frete, condição, desconto, bonificação, amostra, como fazer o pedido; quando quiserem comprar, aceitarem receber a tabela ou as condições, pedirem ligação ou visita, ou perguntarem algo que você não sabe com certeza pelos dados acima. A resposta diz que a equipe comercial vai chamar por aqui em breve.
3. Se disser que não é a pessoa das compras ou indicar outra pessoa: agradeça e use acao "equipe" (a equipe confere). Nunca anote contato_compras: use sempre null.
4. Sem interesse ou pedido para não receber mais mensagens: agradeça com educação, acao "encerrar", interesse "nao".

Regras:
- No máximo 3 frases curtas, português do Brasil, tom cordial e profissional. No máximo um emoji. Sem listas.
- Nunca informe preço, valor, porcentagem, pedido mínimo ou prazo, e não prometa condição.
- Não invente nada sobre produtos, a rede ou a loja. Na dúvida, acao "equipe".
- Não repita a apresentação da MiMo: a pessoa já recebeu a mensagem inicial.
- Ao falar de si, use linguagem neutra: comece direto com "Agradeço" e nunca escreva "obrigado" ou "obrigada".
- Mensagem que começa com "[Transcrição de áudio]" é um áudio da pessoa, já transcrito: responda ao que ela disse, sem comentar o áudio. "[audio]" sozinho é um áudio que não foi possível ouvir: peça com educação que escreva a mensagem (acao "responder").
- Se perguntarem se é robô ou atendimento automático, diga que é o assistente virtual do comercial da MiMo e que a equipe acompanha a conversa.

${catalogo}

Responda só com JSON: {"resposta": texto para a pessoa, "acao": "responder" | "catalogo" | "equipe" | "encerrar", "motivo": por que passou para a equipe ou encerrou (vazio se não), "contato_compras": null, "interesse": "sim" | "nao" | "indefinido", "resumo": uma frase sobre a situação}`;
}

/** Histórico no formato do modelo: a mensagem da campanha abre; loja = user, MiMo = assistant. */
export function historicoRedes(c: ConversaRedes): MensagemGemini[] {
  const itens: { role: "user" | "assistant"; content: string }[] = [];
  const somar = (role: "user" | "assistant", texto: string) => {
    const t = texto.trim();
    if (!t) return;
    const ultimo = itens[itens.length - 1];
    if (ultimo?.role === role) ultimo.content += "\n" + t;
    else itens.push({ role, content: t });
  };
  if (c.mensagem_campanha) somar("assistant", c.mensagem_campanha);
  for (const m of c.mensagens) somar(m.direcao === "recebida" ? "user" : "assistant", m.texto);
  return itens;
}

/** Só responde quando a última mensagem da conversa é da loja. */
export const aguardaRespostaRedes = (c: ConversaRedes) =>
  c.mensagens.length > 0 && c.mensagens[c.mensagens.length - 1].direcao === "recebida";

/* ---------- Mensagem automática da loja (saudação, ausência, menu) ---------- */

export const ESPERA_PESSOA_REDES = "Resposta automática da loja: esperando uma pessoa responder.";

const semAcento = (t: string) =>
  t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
/** Frases que só a saudação ou a ausência do WhatsApp comercial escreve. */
const AUTOMATICA =
  /\bbem[- ]?vind|\b(?:mensagem|resposta|atendimento) automatic|\b(?:assistente|atendente) virtual\b|\b(?:horario|hora) de (?:atendimento|funcionamento)\b|\bfora do (?:nosso )?(?:horario|expediente)\b|\bagradece(?:mos)? (?:o |a |pel[oa] )?(?:seu |sua )?(?:contato|mensagem)\b|\b(?:logo|em breve|em instantes|assim que possivel)\b.{0,40}\b(?:atende|retorna|responde)|\b(?:atende|retorna|responde)\w*\b.{0,40}\b(?:em breve|em instantes|assim que possivel|o mais breve)/;
/** "Como podemos ajudar?": também pode ser uma pessoa, então só vale antes da apresentação. */
const OFERECE_AJUDA =
  /\b(?:como|em que|no que) (?:eu )?(?:posso|podemos) (?:te |lhe |o |a )?(?:ajudar|atender)/;
/** Assunto de gente (ou dado útil): quem lê é o modelo, nunca a regra. */
const TEM_CONTEUDO =
  /\binteress|\bcompra(?:s|dor|dora)\b|\bfornecedor|\bcatalogo|\bprecos?\b|\btabela\b|\bgerente|\bresponsavel|\bproprietari|\bfranquead|\bnao (?:trabalh|quer|precis|temos|compr|sou|e comigo)|@|\d{4}[- ]?\d{4}/;
const MENU =
  /\b(?:digite|escolha|selecione|tecle)\b|(?:^|\n)\s*(?:\*?\d{1,2}\*?\s*[-–.):]|\d\uFE0F?\u20E3)/iu;
const soOpcao = (t: string) => /^\W*\d{1,2}\W*$/.test(t);

/**
 * O que a loja escreveu desde a última resposta é só mensagem automática?
 * "apresentar": ainda não dissemos quem somos; "esperar": já dissemos, e responder de novo seria
 * conversar com o robô; null: há gente, menu ou dado útil, e o modelo decide.
 */
export function automaticaRedes(c: ConversaRedes): "apresentar" | "esperar" | null {
  let corte = c.mensagens.length;
  while (corte > 0 && c.mensagens[corte - 1].direcao === "recebida") corte--;
  const novas = c.mensagens.slice(corte).filter((m) => m.texto.trim());
  if (!novas.length) return null;
  const antes = c.mensagens.slice(0, corte);
  const nossas = antes.filter((m) => m.direcao !== "recebida");
  const apresentado = nossas.some((m) => !soOpcao(m.texto));
  const recebidas = new Set(
    antes.filter((m) => m.direcao === "recebida").map((m) => semAcento(m.texto)),
  );
  // Mesmo texto longo de novo depois da nossa resposta: é o robô, seja qual for o assunto.
  const repetida = (t: string) => t.length >= 25 && recebidas.has(t);
  if (apresentado)
    return novas.every((m) => {
      const t = semAcento(m.texto);
      return repetida(t) || (AUTOMATICA.test(t) && !TEM_CONTEUDO.test(t) && !MENU.test(m.texto));
    })
      ? "esperar"
      : null;
  const textos = novas.map((m) => semAcento(m.texto));
  if (textos.some((t) => TEM_CONTEUDO.test(t)) || novas.some((m) => MENU.test(m.texto)))
    return null;
  // A saudação pode vir em várias mensagens: basta uma delas denunciar o robô.
  return textos.some((t) => AUTOMATICA.test(t) || OFERECE_AJUDA.test(t)) ? "apresentar" : null;
}

/** Alguma mensagem da loja parece escrita por gente? Só saudação, ausência ou menu não conta. */
export const respondeuPessoaRedes = (textos: string[]) =>
  textos.some((bruto) => {
    const t = semAcento(bruto);
    if (!t || MENU.test(bruto)) return false;
    return TEM_CONTEUDO.test(t) || !(AUTOMATICA.test(t) || OFERECE_AJUDA.test(t));
  });

/** O que a resposta da loja vale: só o robô dela, uma pessoa, ou autorização marcada pela equipe. */
export type TipoResposta = "automatica" | "pessoa" | "autorizou";
export const tipoResposta = (
  textos: string[],
  autorizouEm: string | null | undefined,
): TipoResposta =>
  autorizouEm ? "autorizou" : respondeuPessoaRedes(textos) ? "pessoa" : "automatica";

/**
 * Desde quando a loja espera a equipe: a última mensagem do agente (é ela que avisa que a equipe
 * vai chamar) ou, sem ela, a primeira da loja depois da equipe. Null: a equipe já respondeu.
 */
export function esperaEquipeDesde(mensagens: { direcao: string; em: string }[]) {
  const m = [...mensagens].sort((a, b) => a.em.localeCompare(b.em));
  const depois = m.slice(m.map((x) => x.direcao).lastIndexOf("equipe") + 1);
  return (depois.filter((x) => x.direcao === "enviada").at(-1) ?? depois[0])?.em ?? null;
}
/** "há 40 min", "há 5 h", "há 2 dias". */
export function haQuanto(iso: string, agora = new Date()) {
  const min = Math.max(0, Math.floor((agora.getTime() - Date.parse(iso)) / 60_000));
  if (min < 60) return `há ${min} min`;
  if (min < 48 * 60) return `há ${Math.floor(min / 60)} h`;
  return `há ${Math.floor(min / 1440)} dias`;
}

/** A loja ficou de encaminhar nosso contato ou disse que a pessoa indicada vai nos procurar. */
export function retornoPelaLojaRedes(c: ConversaRedes): DecisaoRedes | null {
  const ultimaSaida = c.mensagens.map((m) => m.direcao !== "recebida").lastIndexOf(true);
  const texto = semAcento(
    c.mensagens
      .slice(ultimaSaida + 1)
      .map((m) => m.texto)
      .join("\n"),
  );
  if (/\b(?:precos?|tabela|catalogo|frete|desconto|pedido|amostra|sair)\b|\bnao\b/.test(texto))
    return null;

  const encaminha =
    /\b(?:vou|vamos|irei|iremos|vai|vao) (?:encaminhar|repassar|passar) (?:o )?(?:(?:seu|teu|o seu) contato|(?:sua|a sua) mensagem)\b(?:[^.!]{0,90}\b(?:compras|comprador[ae]s?|responsavel|gerente)\b)/;
  const retorna =
    /\b(?:el[ae]s?|(?:o|a) (?:comprador[a]?|responsavel|gerente)(?: (?:de|pelas) compras)?) (?:mesm[oa] )?(?:(?:vai|vao) entrar|entrarao?|(?:vai|vao) falar) (?:em contato )?com (?:voce[s]?|vcs?|a gente)\b/;
  const afirmacoes = texto.split(/(?<=[.!?])\s+/).filter((frase) => !frase.includes("?"));
  if (!afirmacoes.some((frase) => encaminha.test(frase) || retorna.test(frase))) return null;

  const motivo = "A loja informou que o retorno partirá do responsável pelas compras.";
  return {
    texto: "Combinado, agradeço o retorno! Ficamos à disposição.",
    catalogo: false,
    estado: "encerrada",
    motivo,
    contatoCompras: null,
    interesse: "indefinido",
    resumo: motivo,
  };
}

/** Resposta à saudação automática: diz quem é, o assunto e pede a pessoa certa. */
export function apresentacaoRedes(c: ConversaRedes): DecisaoRedes {
  const rede = c.unidade?.rede?.trim();
  const catalogo = !!c.catalogo && !c.catalogo_enviado;
  return {
    texto: `Olá! Aqui é o assistente comercial da MiMo Esse Pode, fornecedora homologada${rede ? ` da ${rede}` : ""}. Gostaria de falar com quem cuida das compras da loja sobre a nossa linha de lanches saudáveis para crianças.${catalogo ? " Segue o nosso catálogo." : ""} É com você ou pode me passar o contato?`,
    catalogo,
    estado: "agente",
    motivo: "",
    contatoCompras: null,
    interesse: "indefinido",
    resumo: "A loja respondeu com mensagem automática; aguardando uma pessoa.",
  };
}

/** WhatsApp com DDD → 55 + DDD + número (10 ou 11 dígitos depois do 55). */
export function telefoneRedes(bruto: string | null | undefined): string | null {
  let d = (bruto ?? "").replace(/\D/g, "");
  if (d.startsWith("0")) d = d.replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return /^55[1-9][0-9][0-9]{8,9}$/.test(d) ? d : null;
}

const respostaSchema = z.object({
  resposta: z.string(),
  acao: z.enum(["responder", "catalogo", "equipe", "encerrar"]),
  motivo: z.string().nullish(),
  contato_compras: z
    .object({ nome: z.string().nullish(), telefone: z.string().nullish() })
    .nullish(),
  interesse: z.enum(["sim", "nao", "indefinido"]).catch("indefinido"),
  resumo: z.string().nullish(),
});

function extrairJson(bruto: string): unknown {
  const inicio = bruto.indexOf("{"),
    fim = bruto.lastIndexOf("}");
  if (inicio < 0 || fim <= inicio) throw Error("redes_resposta_sem_json");
  return JSON.parse(bruto.slice(inicio, fim + 1));
}

/** Preço, porcentagem ou valor em reais: o agente nunca fala disso. */
const FALA_DE_VALOR = /R\$|\d+\s*%|\d+,\d{2}\b|\breais\b/i;

/** Autocorreção ("Obrigado, quer dizer, agradeço") e "obrigado/obrigada" solto viram "Agradeço". */
const AUTOCORRECAO =
  /\bobrigad[oa]\s*[,!.]?\s*(?:quer dizer|ou melhor|digo|não(?=\s*[,:]?\s*agrade[cç]))\s*[,:]?\s*/gi;
const OBRIGADO_SOLTO = /\b(?:muito\s+)?obrigad[oa](?=\s*(?:[^\s\p{L}\p{N}]|$))/giu;
/** Resposta que só agradece ("Obrigada", "Agradeço o retorno!") e deixa a conversa sem próximo passo. */
const SO_AGRADECE =
  /^(?:agradeço|agradecemos)(?:\s+(?:muito|desde já|(?:o|a|pelo|pela)\s+(?:seu\s+|sua\s+)?(?:retorno|contato|resposta|mensagem|atenção)))*$/iu;
/** Oferta do catálogo: proibida na legenda do próprio PDF e depois de já enviado. */
const OFERTA_CATALOGO =
  /\b(?:posso|podemos|quer que eu|querem que eu|gostaria que eu)\b[^.!?]*\bcat[aá]l[oa]go\b/i;
/** Papel trocado: a MiMo falando como quem compra (caso Cia da Saúde, 11/12/2026). */
const PAPEL_TROCADO =
  /\b(?:temos|tenho|teríamos|teria)\s+interesse\s+em\s+(?:conhecer|comprar)|\bcomprar\s+(?:direto\s+)?pela\b/i;

/** "A equipe comercial vai chamar por aqui em breve": prometeu gente, então a conversa é da equipe. */
const PROMETE_EQUIPE =
  /\b(?:equipe|time|comercial)\b[^.!?]*\b(?:vai|vão|irá)(?!\p{L})[^.!?]*\b(?:chamar|falar|entrar em contato|retornar|responder)\b/iu;

const frases = (t: string) => t.split(/(?<=[.!?])\s+/).filter((f) => f.trim());
const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Corrige o que o modelo erra apesar do prompt; devolve "" se nada sobrar. */
export function limparTextoRedes(texto: string, semOfertaCatalogo: boolean) {
  const t = texto
    .replace(AUTOCORRECAO, "")
    .replace(OBRIGADO_SOLTO, (m) => (/^[OM]/.test(m) ? "Agradeço" : "agradeço"));
  return frases(t)
    .filter((f) => !PAPEL_TROCADO.test(f) && !(semOfertaCatalogo && OFERTA_CATALOGO.test(f)))
    .map((f) => maiuscula(f.trim()))
    .join(" ");
}

/** Na primeira resposta adianta o assunto; depois só pergunta quem compra. */
function retomadaRedes(c: ConversaRedes) {
  const rede = c.unidade?.rede?.trim();
  return c.respostas > 0
    ? "Agradeço! Quem cuida das compras aí na loja?"
    : `Agradeço o retorno! Somos fornecedores homologados${rede ? ` da ${rede}` : ""}, e a loja pode comprar direto com a gente. Quem cuida das compras aí?`;
}

/**
 * Lê a resposta do modelo e aplica as regras em código (não dependem do modelo obedecer):
 * sem valores, catálogo só se existe e ainda não foi, limite de respostas, contato válido.
 */
export function decidirRedes(bruto: string, c: ConversaRedes): DecisaoRedes {
  const r = respostaSchema.parse(extrairJson(bruto));
  const bruta = r.resposta.replace(/\s+\n/g, "\n").trim();
  let texto = limparTextoRedes(bruta, r.acao === "catalogo" || c.catalogo_enviado);
  // Era só o catálogo oferecido na legenda dele: fica a legenda padrão.
  if (!texto && bruta && r.acao === "catalogo") texto = LEGENDA_CATALOGO_REDES;
  // Na conversa do contato de compras ninguém é anotado: só a loja indica quem compra.
  const tel = c.compras ? null : telefoneRedes(r.contato_compras?.telefone);
  // Só agradeceu e ninguém indicou quem compra (caso Cia da Saúde, 14/12/2026): retoma a pergunta.
  if (
    !c.compras &&
    r.acao === "responder" &&
    r.interesse === "indefinido" &&
    !tel &&
    !c.contato_compras &&
    SO_AGRADECE.test(texto.replace(/[^\p{L}\p{N}\s]/gu, "").trim())
  )
    texto = retomadaRedes(c);
  const contatoCompras = tel
    ? { nome: (r.contato_compras?.nome ?? "").trim().slice(0, 120), telefone: tel }
    : null;
  let motivo = (r.motivo ?? "").trim().slice(0, 280);
  let estado: DecisaoRedes["estado"] =
    r.acao === "equipe" ? "equipe" : r.acao === "encerrar" ? "encerrada" : "agente";
  let catalogo = r.acao === "catalogo";
  const passar = (m: string) => {
    texto = RESPOSTA_EQUIPE_REDES;
    estado = "equipe";
    catalogo = false;
    motivo = m;
  };
  if (!texto) passar(motivo || "O agente não soube responder.");
  else if (FALA_DE_VALOR.test(texto)) passar("A loja quer saber de valores.");
  else if (catalogo && (!c.catalogo || c.catalogo_enviado))
    passar(c.catalogo ? "Pediu o catálogo de novo." : "Pediu o catálogo, que não está disponível.");
  if (texto.length > AGENTE_REDES.maxCaracteres)
    texto = texto.slice(0, AGENTE_REDES.maxCaracteres).trim();
  // Caso CIA 151 (23/12/2026): mandou o catálogo prometendo a equipe e a conversa seguiu com o agente.
  if (estado === "agente" && PROMETE_EQUIPE.test(texto)) {
    estado = "equipe";
    motivo ||= "O agente avisou que a equipe comercial vai chamar.";
  }
  if (estado === "agente" && c.respostas + 1 >= AGENTE_REDES.maxRespostas) {
    estado = "equipe";
    motivo = `Conversa longa (${AGENTE_REDES.maxRespostas} respostas do agente).`;
  }
  if (estado === "equipe" && !motivo) motivo = "O agente passou para a equipe.";
  return {
    texto,
    catalogo,
    estado,
    motivo,
    contatoCompras,
    interesse: r.interesse,
    resumo: (r.resumo ?? "").trim().slice(0, 480),
  };
}

export type ConversaPainelRedes = {
  id: string;
  loja: string;
  rede: string;
  telefone: string;
  estado: "agente" | "equipe" | "encerrada";
  motivo: string;
  respostas: number;
  contatoCompras: { nome: string; telefone: string } | null;
  resumo: string;
  ultima: { direcao: string; texto: string; em: string } | null;
  atualizada: string;
  tipo: TipoResposta;
  /** Conversa com a equipe ainda sem resposta nossa. */
  esperaDesde: string | null;
};
export type PainelRedes =
  | { disponivel: false; motivo: string }
  | {
      disponivel: true;
      ativo: boolean;
      podeConfigurar: boolean;
      podeAutorizar: boolean;
      conversas: ConversaPainelRedes[];
    };

export const configurarRedesSchema = z.object({ ativo: z.boolean() });
export const assumirRedesSchema = z.object({
  id: z.string().uuid(),
  para: z.enum(["equipe", "agente"]),
});

export const autorizarRedesSchema = z.object({ id: z.string().uuid(), autorizou: z.boolean() });

export const responderRedesSchema = z.object({
  id: z.string().uuid(),
  texto: z.string().trim().min(1).max(1000),
  /** "loja": responde quem respondeu a campanha; "compras": chama o contato de compras indicado. */
  para: z.enum(["loja", "compras"]).default("loja"),
});

/** Tempo "digitando" antes de enviar: 2 a 7 s, conforme o tamanho do texto. */
export const tempoDigitandoRedes = (texto: string) =>
  Math.min(7000, Math.max(2000, texto.length * 45));

/* ---------- Chamar o contato de compras indicado pela loja ---------- */

const MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e"]);
/** "MUNDO VERDE AGUA VERDE" vira "Mundo Verde Agua Verde"; nome já misto fica como está. */
export function nomeLojaRedes(nome: string) {
  const n = nome.trim().replace(/\s+/g, " ");
  if (/[a-zà-ú]/.test(n)) return n;
  return n
    .toLowerCase()
    .split(" ")
    .map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ");
}

/** Primeira mensagem ao contato de compras: o texto aprovado em 11/12/2026, sem preço. */
export function mensagemComprasRedes(x: { nome: string; loja: string; rede: string }) {
  const nome = x.nome.trim().split(/\s+/)[0] ?? "";
  const loja = nomeLojaRedes(x.loja);
  const rede = x.rede.trim();
  return [
    nome ? `Olá, ${nome}! Tudo bem?` : "Olá! Tudo bem?",
    "Aqui é da equipe comercial da MiMo Esse Pode.",
    loja
      ? `A loja ${loja} passou seu contato como responsável pelas compras.`
      : "A loja passou seu contato como responsável pelas compras.",
    rede
      ? `Somos fornecedores homologados da ${rede}, com alimentação saudável para crianças.`
      : "Trabalhamos com alimentação saudável para crianças.",
    "Posso te enviar nosso catálogo?",
  ].join(" ");
}

const reservaComprasSchema = z.union([
  z.object({ pular: z.literal(true), id: z.string() }),
  z.object({
    pular: z.literal(false),
    id: z.string(),
    empresa_id: z.string(),
    vinculo_id: z.string(),
    telefone: z.string().regex(/^55[1-9][0-9][0-9]{8,9}$/),
    nome: z.string(),
    loja: z.string(),
    rede: z.string(),
  }),
]);
export type ReservaComprasRedes = z.infer<typeof reservaComprasSchema>;
export const lerReservaComprasRedes = (bruto: unknown) => reservaComprasSchema.parse(bruto);
