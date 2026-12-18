import { z } from "zod";
import { problemaMensagem } from "./mimo-central-disparos";
import { tipoResposta } from "./mimo-redes-agente";

/**
 * Prospecção em massa da Carteira MiMo (franquias). Módulo puro, usado na tela e no servidor.
 * Regras de segurança (um primeiro contato por número, uma campanha do mês por mês, limite diário, horário comercial, número separado
 * do agente) ficam no banco: ver as migrações 0073 e 0102.
 */
export const LIMITE_DIARIO_PADRAO = 40;
export const SITUACAO_PROSPECTAVEL = "Não abordado";

export const filtrosProspeccaoSchema = z
  .object({
    rede: z.string().trim().max(200).default(""),
    grupo: z.string().trim().max(200).default(""),
    uf: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^([A-Z]{2})?$/)
      .default(""),
    classe: z.enum(["", "A", "B", "C"]).default(""),
  })
  .strict();
export type FiltrosProspeccao = z.infer<typeof filtrosProspeccaoSchema>;

export const campanhaProspeccaoSchema = z
  .object({
    nome: z.string().trim().min(2, "Dê um nome à campanha.").max(120),
    mensagem: z
      .string()
      .trim()
      .min(20, "Escreva a mensagem (pelo menos 20 caracteres).")
      .max(1500, "A mensagem pode ter até 1.500 caracteres."),
    vinculoId: z.string().uuid("Escolha o número de envio."),
    limiteDiario: z.number().int().min(1).max(100),
    filtros: filtrosProspeccaoSchema,
    /** Dia em que a campanha do mês começa (AAAA-MM-DD). Sem ele, é primeiro contato. */
    inicio: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Escolha o dia de início.")
      .optional(),
  })
  .strict()
  .superRefine((d, ctx) => {
    const problema = d.inicio ? problemaMensagem(d.mensagem) : null;
    if (problema) ctx.addIssue({ code: "custom", path: ["mensagem"], message: problema });
  });
export type CampanhaProspeccaoInput = z.infer<typeof campanhaProspeccaoSchema>;

/** Celular brasileiro no formato do banco: 55 + DDD + 9 + oito dígitos. Fixo ou incompleto = null. */
export function telefoneProspeccao(valor: string | null | undefined) {
  let d = (valor ?? "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  d = d.replace(/^0+/, "");
  return /^[1-9]\d9\d{8}$/.test(d) ? `55${d}` : null;
}

/** O WhatsApp informa algumas contas antigas sem o nono dígito: compara as duas formas. */
export const semNonoDigito = (t: string) =>
  t.length === 13 && t.startsWith("55") ? t.slice(0, 4) + t.slice(5) : t;
/** Como telefoneProspeccao, completando o nono dígito que faltar em celular (começa com 6 a 9). */
function celularComNono(valor: string | null | undefined) {
  const d = (valor ?? "").replace(/\D/g, "");
  return telefoneProspeccao(/^55[1-9]\d[6-9]\d{7}$/.test(d) ? `${d.slice(0, 4)}9${d.slice(4)}` : d);
}

export function primeiroNome(nome: string) {
  const p = nome.trim().split(/\s+/)[0] ?? "";
  if (!/^\p{L}{2,}$/u.test(p)) return "";
  return p[0].toLocaleUpperCase("pt-BR") + p.slice(1).toLocaleLowerCase("pt-BR");
}

/**
 * Texto final de um envio. `{Olá|Oi}` sorteia uma das opções (mensagens variadas reduzem o risco
 * de bloqueio); `{nome}` vira o primeiro nome do contato e `{unidade}` o nome da unidade. Sem
 * nome, a vírgula e o espaço antes de `{nome}` somem ("Olá, {nome}!" vira "Olá!").
 */
export function renderMensagemProspeccao(
  mensagem: string,
  dados: { nome: string; unidade: string },
  sortear: () => number = Math.random,
) {
  let texto = mensagem;
  for (let i = 0; i < 10; i++) {
    const proximo = texto.replace(/\{([^{}]*\|[^{}]*)\}/g, (_, grupo: string) => {
      const opcoes = grupo.split("|").map((s) => s.trim());
      return opcoes[Math.min(opcoes.length - 1, Math.floor(sortear() * opcoes.length))] ?? "";
    });
    if (proximo === texto) break;
    texto = proximo;
  }
  const nome = primeiroNome(dados.nome);
  texto = nome ? texto.replace(/\{nome\}/gi, nome) : texto.replace(/[,\s]*\{nome\}/gi, "");
  const unidade = dados.unidade.trim();
  texto = unidade ? texto.replace(/\{unidade\}/gi, unidade) : texto.replace(/\s*\{unidade\}/gi, "");
  return texto.replace(/[ \t]{2,}/g, " ").trim();
}

export type UnidadeProspeccao = {
  id: string;
  nome: string;
  rede: string;
  grupo: string;
  uf: string;
  classe: string;
  situacao: string;
};
export type VinculoContatoProspeccao = { unidade_id: string; contato_id: string; papel: string };
export type ContatoProspeccao = { id: string; nome: string; telefone: string; whatsapp: string };
export type DestinoProspeccao = {
  unidade_id: string;
  contato_id: string;
  nome: string;
  unidade: string;
  telefone: string;
};

const igual = (a: string, b: string) =>
  a.trim().toLocaleLowerCase("pt-BR") === b.trim().toLocaleLowerCase("pt-BR");
const PRIORIDADE: Record<string, number> = { Comprador: 0, Proprietário: 1, Outro: 2 };

function unidadeNosCampos(u: UnidadeProspeccao, f: FiltrosProspeccao) {
  return (
    (!f.rede || igual(u.rede, f.rede)) &&
    (!f.grupo || igual(u.grupo, f.grupo)) &&
    (!f.uf || igual(u.uf, f.uf)) &&
    (!f.classe || u.classe === f.classe)
  );
}
export const unidadeNoFiltro = (u: UnidadeProspeccao, f: FiltrosProspeccao) =>
  u.situacao === SITUACAO_PROSPECTAVEL && unidadeNosCampos(u, f);

/**
 * Um contato por unidade (comprador, depois proprietário, depois outro) e um envio por número:
 * quem é dono de várias unidades recebe uma mensagem só, pela primeira unidade.
 */
export function montarDestinosProspeccao(
  unidades: UnidadeProspeccao[],
  vinculos: VinculoContatoProspeccao[],
  contatos: ContatoProspeccao[],
  filtros: FiltrosProspeccao,
) {
  const porId = new Map(contatos.map((c) => [c.id, c]));
  const porUnidade = new Map<string, VinculoContatoProspeccao[]>();
  for (const v of vinculos)
    porUnidade.set(v.unidade_id, [...(porUnidade.get(v.unidade_id) ?? []), v]);
  const alvo = unidades
    .filter((u) => unidadeNoFiltro(u, filtros))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR") || a.id.localeCompare(b.id));
  const usados = new Set<string>();
  const destinos: DestinoProspeccao[] = [];
  let semCelular = 0;
  let repetidos = 0;
  for (const u of alvo) {
    const candidatos = (porUnidade.get(u.id) ?? [])
      .map((v) => ({ v, c: porId.get(v.contato_id) }))
      .filter((x): x is { v: VinculoContatoProspeccao; c: ContatoProspeccao } => !!x.c)
      .map(({ v, c }) => ({
        c,
        papel: PRIORIDADE[v.papel] ?? 3,
        telefone: telefoneProspeccao(c.whatsapp) ?? telefoneProspeccao(c.telefone),
      }))
      .filter((x): x is { c: ContatoProspeccao; papel: number; telefone: string } => !!x.telefone)
      .sort(
        (a, b) =>
          a.papel - b.papel ||
          a.c.nome.localeCompare(b.c.nome, "pt-BR") ||
          a.c.id.localeCompare(b.c.id),
      );
    if (!candidatos.length) {
      semCelular++;
      continue;
    }
    const livre = candidatos.find((x) => !usados.has(x.telefone));
    if (!livre) {
      repetidos++;
      continue;
    }
    usados.add(livre.telefone);
    destinos.push({
      unidade_id: u.id,
      contato_id: livre.c.id,
      nome: livre.c.nome.trim(),
      unidade: u.nome.trim(),
      telefone: livre.telefone,
    });
  }
  return { destinos, unidades: alvo.length, semCelular, repetidos };
}

/* ---------- Campanha do mês: só para quem já respondeu (migração 0102) ---------- */

const doisDigitos = (n: number) => String(n).padStart(2, "0");
/** Primeiro dia útil do mês que vem. Pula 1º de janeiro e 1º de maio; outros feriados, a pessoa ajusta. */
export function inicioProximoMes(hoje = new Date()) {
  const d = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 1, 12);
  if (d.getMonth() === 0 || d.getMonth() === 4) d.setDate(2);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
}
/** "2027-01-04" → "janeiro de 2027". */
export const mesDaCampanha = (inicio: string) =>
  new Date(`${inicio}T12:00:00Z`).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
/** Ligada, mas ainda esperando o dia de início. */
export const campanhaAgendada = (
  c: { estado: string; inicio?: string | null },
  agora = new Date(),
) =>
  c.estado === "ativa" &&
  !!c.inicio &&
  c.inicio > agora.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

export type ConversaMensal = {
  id: string;
  envio_id: string;
  unidade_id: string;
  origem_id: string | null;
  contato_compras: { nome?: string | null; telefone?: string | null } | null;
  created_at: string;
  /** Chip que recebeu a resposta. */
  vinculo_id: string;
  /** Migração 0103; sem ela a coluna não vem. */
  autorizou_em?: string | null;
};
export type EnvioMensal = {
  id: string;
  telefone: string;
  nome: string;
  contato_id: string | null;
  mes: string | null;
};

/**
 * Quem recebe a campanha do mês: um contato por unidade que já respondeu (o de compras, se ele
 * respondeu; senão, o da conversa mais recente) e um envio por número. Só entra quem
 * respondeu ao chip da campanha: por outro chip, seria contato novo para o WhatsApp. Resposta só
 * automática não conta, a não ser que a equipe marque que a loja autorizou. Ficam fora também quem
 * pediu SAIR, unidade "Sem interesse" e quem já está na campanha do mês.
 */
export function montarDestinosMensal(
  base: {
    unidades: UnidadeProspeccao[];
    conversas: ConversaMensal[];
    mensagens: { conversa_id: string; texto: string }[];
    envios: EnvioMensal[];
    saidas: string[];
  },
  filtros: FiltrosProspeccao,
  inicio: string,
  vinculoId: string,
) {
  const meu = destinosDasConversas(
    { ...base, conversas: base.conversas.filter((c) => c.vinculo_id === vinculoId) },
    filtros,
    inicio,
  );
  const minhas = new Set(meu.destinos.map((d) => d.unidade_id));
  const outroChip = destinosDasConversas(base, filtros, inicio).destinos.filter(
    (d) => !minhas.has(d.unidade_id),
  ).length;
  return { ...meu, outroChip };
}

function destinosDasConversas(
  base: Parameters<typeof montarDestinosMensal>[0],
  filtros: FiltrosProspeccao,
  inicio: string,
) {
  const unidades = new Map(base.unidades.map((u) => [u.id, u]));
  const envios = new Map(base.envios.map((e) => [e.id, e]));
  const conversas = new Map(base.conversas.map((c) => [c.id, c]));
  const textos = new Map<string, string[]>();
  for (const m of base.mensagens)
    textos.set(m.conversa_id, [...(textos.get(m.conversa_id) ?? []), m.texto]);
  const saidas = new Set(base.saidas.map(semNonoDigito));
  const mes = `${inicio.slice(0, 7)}-01`;
  const noMes = new Set(base.envios.filter((e) => e.mes === mes).map((e) => e.telefone));
  const fora = { automaticas: 0, sairam: 0, semInteresse: 0, jaNoMes: 0 };
  const unidadesUsadas = new Set<string>();
  const usados = new Set<string>();
  const destinos: (Omit<DestinoProspeccao, "contato_id"> & { contato_id: string | null })[] = [];
  const ordenadas = [...base.conversas].sort(
    (a, b) =>
      Number(!!b.origem_id) - Number(!!a.origem_id) || b.created_at.localeCompare(a.created_at),
  );
  for (const c of ordenadas) {
    const u = unidades.get(c.unidade_id);
    if (!u || !unidadeNosCampos(u, filtros) || unidadesUsadas.has(u.id)) continue;
    const envio = envios.get(c.envio_id);
    const indicado = c.origem_id ? conversas.get(c.origem_id)?.contato_compras : null;
    const telefone = c.origem_id ? celularComNono(indicado?.telefone) : (envio?.telefone ?? null);
    if (!telefone || usados.has(telefone)) continue;
    if (tipoResposta(textos.get(c.id) ?? [], c.autorizou_em) === "automatica") {
      fora.automaticas++;
      continue;
    }
    usados.add(telefone);
    if (saidas.has(semNonoDigito(telefone))) {
      fora.sairam++;
      continue;
    }
    unidadesUsadas.add(u.id);
    if (u.situacao === "Sem interesse") fora.semInteresse++;
    else if (noMes.has(telefone)) fora.jaNoMes++;
    else
      destinos.push({
        unidade_id: u.id,
        contato_id: c.origem_id ? null : (envio?.contato_id ?? null),
        nome: ((c.origem_id ? indicado?.nome : envio?.nome) ?? "").trim(),
        unidade: u.nome.trim(),
        telefone,
      });
  }
  return { destinos, ...fora };
}

export const ESTADOS_ENVIO = [
  "pendente",
  "enviando",
  "enviada",
  "falha",
  "incerta",
  "pulada",
] as const;
export type EstadoEnvio = (typeof ESTADOS_ENVIO)[number];
export const ROTULO_ENVIO: Record<EstadoEnvio, string> = {
  pendente: "Na fila",
  enviando: "Enviando",
  enviada: "Enviada",
  falha: "Recusada pelo WhatsApp",
  incerta: "Sem confirmação",
  pulada: "Não enviada",
};
export type ContagemEnvios = Record<EstadoEnvio, number>;
export const contagemVazia = (): ContagemEnvios => ({
  pendente: 0,
  enviando: 0,
  enviada: 0,
  falha: 0,
  incerta: 0,
  pulada: 0,
});

const PALAVRAS_SAIDA = new Set([
  "sair",
  "quero sair",
  "parar",
  "pare",
  "stop",
  "cancelar",
  "descadastrar",
  "remover",
  "me remova",
  "me remove",
  "me tira",
  "me tire",
]);
const CORTESIAS =
  /\b(?:por favor|porfavor|pfv|pf|obrigad[oa]|grat[oa]|ok|oi|ola|bom dia|boa tarde|boa noite)\b/g;
const PEDIDO_SAIDA =
  /\b(?:nao (?:quero|desejo) (?:mais )?receber|nao (?:me )?(?:mande|mandem|envie|enviem) mais|nao me (?:mande|mandem|envie|enviem)|(?:pare|parem|para) de (?:me )?(?:mandar|enviar)|(?:tir[ae]|remov[ae]|exclu[ai]) (?:o )?meu (?:numero|contato)|me (?:tir[ae]|remov[ae]|exclu[ai]) (?:da|dessa|desta) lista|descadastr\w*)\b/;

/**
 * A resposta à prospecção pede para não receber mais mensagens? "SAIR" sozinho (com cortesias como
 * "por favor"), as palavras usuais de parada, ou frases como "não quero receber". Uma frase que só
 * contém a palavra "sair" ("vou sair agora, falo depois") não conta: perderia o contato à toa.
 */
export function pedidoSaidaProspeccao(texto: string | null | undefined) {
  const t = (texto ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!t) return false;
  if (PEDIDO_SAIDA.test(t)) return true;
  const resto = t.replace(CORTESIAS, " ").replace(/\s+/g, " ").trim();
  return PALAVRAS_SAIDA.has(resto);
}

/** Dias úteis que faltam para esvaziar a fila no limite diário. */
export function diasUteisRestantes(pendentes: number, limiteDiario: number) {
  return pendentes <= 0 ? 0 : Math.ceil(pendentes / Math.max(limiteDiario, 1));
}
