import { z } from "zod";
import { FRASES_AQUECIMENTO_CATEGORIAS as FRASES } from "./aquecimento-shared";

/**
 * Aquecimento automático dos chips de disparo da prospecção: os chips trocam mensagens curtas
 * entre si, em ritmo de uso normal, para o WhatsApp não ver um número novo que só fala com
 * desconhecidos. As conversas entre números da própria MiMo nunca viram lead (o webhook as ignora).
 */
export const AQUECIMENTO = {
  /** Horário de São Paulo, todos os dias: [início, fim). */
  horaInicio: 8,
  horaFim: 21,
  /** Chance de abrir conversa, por par de chips, a cada execução do cron (5 min): ~20 por par/dia. */
  chanceConversaNova: 0.13,
  /** Teto de mensagens enviadas por chip no dia, somando aberturas e respostas. */
  maxEnviosChipDia: 30,
  /** Um chip não abre conversa se enviou algo há menos que isso. */
  intervaloChipMinutos: 8,
  /** Uma conversa tem no máximo 4 mensagens. Chance de cada mensagem ganhar resposta: */
  chanceResposta: [0.9, 0.6, 0.35] as const,
  /** Resposta que passou disso sem sair (fora do horário, cron parado) é cancelada. */
  validadeRespostaMinutos: 120,
  maxDias: 30,
  /** Envios simultâneos por execução (cada chip entra em no máximo um). */
  maxAcoesPorExecucao: 20,
} as const;
export const MAX_PASSOS = AQUECIMENTO.chanceResposta.length + 1;

/** Telefone brasileiro como chave: com e sem o nono dígito viram o mesmo número. */
export function chaveTelefoneBr(valor: string) {
  const d = valor.replace(/\D/g, "");
  return /^55[1-9][0-9]9[0-9]{8}$/.test(d) ? d.slice(0, 4) + d.slice(5) : d;
}
export function mesmoTelefoneBr(a: string, b: string) {
  const x = chaveTelefoneBr(a);
  return x.length >= 12 && x === chaveTelefoneBr(b);
}

/** Data (AAAA-MM-DD), hora e início do dia em São Paulo (sem horário de verão desde 2019). */
export function relogioSP(agora: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(agora)
      .map((x) => [x.type, x.value]),
  );
  const data = `${p.year}-${p.month}-${p.day}`;
  return { data, hora: Number(p.hour), inicioDia: new Date(`${data}T00:00:00-03:00`) };
}

export function somarDias(data: string, dias: number) {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export const configurarAquecimentoSchema = z
  .object({ ativo: z.boolean(), ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
  .strict();

/** A data final vale de hoje até 30 dias à frente. */
export function validarAte(ate: string, hoje: string) {
  if (ate < hoje) return "A data final já passou.";
  if (ate > somarDias(hoje, AQUECIMENTO.maxDias))
    return `O aquecimento vai até ${AQUECIMENTO.maxDias} dias à frente.`;
  return "";
}

const sortearDe = <T>(lista: readonly T[], sortear: () => number) =>
  lista[Math.min(lista.length - 1, Math.floor(sortear() * lista.length))];

const SAUDACOES = {
  manha: ["Bom dia!", "Bom diaa", "Opa, bom dia!", "Bom dia, tudo certo?"],
  tarde: ["Boa tarde!", "Opa, boa tarde!", "Boa tarde, tudo certo?"],
  noite: ["Boa noite!", "Opa, boa noite!"],
};
/** Abre com pergunta ou assunto do dia; responde, agradece, confirma. */
const POR_PASSO: Record<number, string[]> = {
  1: [...FRASES.perguntas, ...FRASES.cotidiano],
  2: [...FRASES.respostas, ...FRASES.confirmacoes],
  3: [...FRASES.agradecimentos, ...FRASES.cotidiano, ...FRASES.perguntas],
  4: [...FRASES.confirmacoes, ...FRASES.agradecimentos],
};

export function textoAquecimento(
  passo: number,
  hora: number,
  sortear: () => number,
  anterior?: string,
) {
  const opcoes = (POR_PASSO[passo] ?? POR_PASSO[4]).filter((f) => f !== anterior);
  const frase = sortearDe(opcoes, sortear);
  if (passo !== 1 || sortear() < 0.5) return frase;
  const saudacao = sortearDe(
    hora < 12 ? SAUDACOES.manha : hora < 18 ? SAUDACOES.tarde : SAUDACOES.noite,
    sortear,
  );
  return `${saudacao} ${frase}`;
}

/** Minutos até a resposta (2 a 23) e "digitando..." antes do envio (2 a 7 s). */
export const minutosAteResposta = (sortear: () => number) => 2 + Math.floor(sortear() * 22);
export const digitandoMs = (sortear: () => number) => 2000 + Math.floor(sortear() * 5000);

export type ChipAquecimento = { id: string; numero: string };
export type UsoChip = { enviadas: number; ultima: Date | null };

/** Quem abre a conversa: um chip abaixo do teto do dia e parado há algum tempo; o outro recebe. */
export function escolherPar(
  chips: ChipAquecimento[],
  uso: Map<string, UsoChip>,
  agora: Date,
  sortear: () => number,
) {
  if (chips.length < 2) return null;
  const limite = agora.getTime() - AQUECIMENTO.intervaloChipMinutos * 60_000;
  const livres = chips.filter((c) => {
    const u = uso.get(c.id);
    return (
      !u ||
      (u.enviadas < AQUECIMENTO.maxEnviosChipDia && (!u.ultima || u.ultima.getTime() <= limite))
    );
  });
  if (!livres.length) return null;
  const de = sortearDe(livres, sortear);
  const para = sortearDe(
    chips.filter((c) => c.id !== de.id),
    sortear,
  );
  return { de, para };
}
