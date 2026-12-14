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
    }),
  ),
  catalogo: z.object({ id: z.string(), path: z.string(), mime: z.string() }).nullish(),
});
export type ConversaRedes = z.infer<typeof conversaSchema>;
export const lerConversaRedes = (bruto: unknown) => conversaSchema.parse(bruto);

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
   - Se indicar outra pessoa (ex.: "o contato de compras é 41 99999-9999 Ana"): quem escreveu NÃO é essa pessoa. Não chame quem escreveu pelo nome indicado nem diga "vamos falar com você". Anote em contato_compras o nome e o WhatsApp com DDD. Se faltar o número, peça (acao "responder"). Com o número, agradeça a indicação e diga que a equipe comercial vai chamar essa pessoa pelo nome (ex.: "Agradeço a indicação! Nossa equipe comercial vai falar com a Ana."), acao "equipe".
2. Se a pessoa quiser conhecer os produtos ou aceitar o catálogo: acao "catalogo". O texto vai como legenda do próprio PDF, então diga que segue o catálogo (ex.: "Segue o nosso catálogo!"); nunca pergunte se pode enviar nem ofereça o catálogo nesse texto.
3. Use acao "equipe" quando perguntarem preço, tabela, pedido mínimo, prazo, frete, condição, desconto, bonificação, amostra, como fazer o pedido; quando quiserem comprar, pedirem ligação ou visita, reclamarem, ou perguntarem algo que você não sabe com certeza pelos dados acima. A resposta diz que a equipe comercial vai chamar por aqui em breve.
4. Sem interesse (não querem, não trabalham com linha infantil e não querem conhecer, loja fechando): agradeça com educação, acao "encerrar", interesse "nao".

Regras:
- No máximo 3 frases curtas, português do Brasil, tom cordial e profissional. No máximo um emoji. Sem listas.
- Nunca informe preço, valor, porcentagem, pedido mínimo ou prazo, e não prometa condição.
- Não invente nada sobre produtos, a rede ou a loja. Na dúvida, acao "equipe".
- Não repita a apresentação da MiMo: a loja já recebeu a mensagem inicial (exceção: a frase de adiantamento depois de uma resposta automática).
- Ao falar de si, use linguagem neutra: comece direto com "Agradeço" e nunca escreva "obrigado" ou "obrigada". Nunca se corrija no meio do texto ("quer dizer", "ou melhor").
- Resposta automática da loja (ex.: "agradece seu contato. Como podemos ajudar?", "logo já lhe atenderemos", "em breve retornaremos", "pode ir nos adiantando o assunto", horário de atendimento): adiante o assunto em uma frase (a MiMo é fornecedora homologada da ${rede} e a loja pode comprar direto com a gente) e pergunte quem cuida das compras, interesse "indefinido". Se o catálogo estiver disponível e ainda não foi enviado, use acao "catalogo" (ex.: "Adiantando: somos fornecedores homologados da ${rede}, e a loja pode comprar direto com a gente. Segue o nosso catálogo. Quem cuida das compras aí?"); senão, acao "responder".
- Se perguntarem se é robô ou atendimento automático, diga que é o assistente virtual do comercial da MiMo e que a equipe acompanha a conversa.
- Nunca responda só com um agradecimento: enquanto não souber quem cuida das compras, termine com essa pergunta.
- Só cumprimento ou "ok": responda curto e retome a pergunta de quem cuida das compras.
- Pedido para não receber mais mensagens: acao "encerrar", interesse "nao".
- Não peça um dado que a loja já deu.

Loja: ${loja || "sem cadastro"}. Contato cadastrado: ${c.contato?.trim() || "sem nome"}.
${catalogo}
${contato}

Responda só com JSON: {"resposta": texto para a loja, "acao": "responder" | "catalogo" | "equipe" | "encerrar", "motivo": por que passou para a equipe ou encerrou (vazio se não), "contato_compras": {"nome": ..., "telefone": DDD e número} ou null, "interesse": "sim" | "nao" | "indefinido", "resumo": uma frase sobre a situação da loja}`;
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
const AUTOCORRECAO = /\bobrigad[oa]\s*[,!.]?\s*(?:quer dizer|ou melhor|digo)\s*[,:]?\s*/gi;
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
  const tel = telefoneRedes(r.contato_compras?.telefone);
  // Só agradeceu e ninguém indicou quem compra (caso Cia da Saúde, 14/12/2026): retoma a pergunta.
  if (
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
};
export type PainelRedes =
  | { disponivel: false; motivo: string }
  | { disponivel: true; ativo: boolean; podeConfigurar: boolean; conversas: ConversaPainelRedes[] };

export const configurarRedesSchema = z.object({ ativo: z.boolean() });
export const assumirRedesSchema = z.object({
  id: z.string().uuid(),
  para: z.enum(["equipe", "agente"]),
});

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
