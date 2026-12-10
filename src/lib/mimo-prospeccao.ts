import { z } from "zod";

/**
 * Prospecção em massa da Carteira MiMo (franquias). Módulo puro, usado na tela e no servidor.
 * Regras de segurança (um contato por número, limite diário, horário comercial, número separado
 * do agente) ficam no banco: ver a migração 0073.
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
  })
  .strict();
export type CampanhaProspeccaoInput = z.infer<typeof campanhaProspeccaoSchema>;

/** Celular brasileiro no formato do banco: 55 + DDD + 9 + oito dígitos. Fixo ou incompleto = null. */
export function telefoneProspeccao(valor: string | null | undefined) {
  let d = (valor ?? "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  d = d.replace(/^0+/, "");
  return /^[1-9]\d9\d{8}$/.test(d) ? `55${d}` : null;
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

export function unidadeNoFiltro(u: UnidadeProspeccao, f: FiltrosProspeccao) {
  return (
    u.situacao === SITUACAO_PROSPECTAVEL &&
    (!f.rede || igual(u.rede, f.rede)) &&
    (!f.grupo || igual(u.grupo, f.grupo)) &&
    (!f.uf || igual(u.uf, f.uf)) &&
    (!f.classe || u.classe === f.classe)
  );
}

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
