// Segundo aviso de lead qualificado sem resposta (dono, 21/12/2026: com alguém da MiMo na conversa a venda
// sai 11 vezes mais, e 388 conversas terminaram em "vou encaminhar à equipe" sem ninguém depois).
import type { EscalacaoQualificada } from "./mimo-agente-escalacoes.server";
import { trechoDoAviso } from "./mimo-agente-quentes";
import { feriadosNacionais } from "./mimo-vendas-mensais";

const HORA = 3_600_000;
// São Paulo não tem horário de verão desde 2019: UTC−3 fixo, como no resto do painel.
const SP = 3 * HORA;
/** Marca gravada no `erro` do aviso aceito: o segundo aviso já saiu (ou ficou incerto) para este lead. */
export const MARCAS_SEM_RESPOSTA = { enviado: "sem_resposta_avisado", incerto: "sem_resposta_incerto" } as const;
/** Um aviso vencido há mais de 3 h já não ajuda; a folga cobre uma pausa curta do job. */
const TOLERANCIA_MS = 3 * HORA;

/**
 * Fim de 1 hora útil (09h às 18h, segunda a sexta, fora feriado nacional, horário de São Paulo) contada
 * de `inicio`. Lead escalado fora do horário conta a partir da abertura seguinte.
 */
export function prazoUmaHoraUtil(inicio: string | Date): Date {
  let t = new Date(inicio).getTime(), resta = HORA;
  for (;;) {
    const local = new Date(t - SP);
    const meiaNoite = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + SP;
    const semana = local.getUTCDay();
    if (semana > 0 && semana < 6 && !feriadosNacionais(local.getUTCFullYear()).has(local.toISOString().slice(0, 10))) {
      const de = Math.max(t, meiaNoite + 9 * HORA), fecha = meiaNoite + 18 * HORA;
      if (de + resta <= fecha) return new Date(de + resta);
      if (de < fecha) resta -= fecha - de;
    }
    t = meiaNoite + 24 * HORA;
  }
}

/**
 * O aviso mais recente de cada lead que venceu 1 hora útil sem a equipe marcar atendimento no grupo.
 * Ficam fora os leads que já receberam o segundo aviso (uma vez por lead), os que alguém da MiMo
 * respondeu na conversa e os já encerrados (leadEncerrado) ou com a conversa bloqueada.
 */
export function avisosSemResposta(
  escalacoes: EscalacaoQualificada[],
  agora: Date,
  fora: { avisados?: Set<string>; respondidos?: Set<string>; encerrados?: Set<string> } = {},
) {
  const ultimo = new Map<string, EscalacaoQualificada>();
  for (const e of escalacoes) {
    const u = ultimo.get(e.lead_id);
    if (!u || Date.parse(e.criado_em) > Date.parse(u.criado_em)) ultimo.set(e.lead_id, e);
  }
  const marcados = new Set(escalacoes
    .filter((e) => e.erro?.startsWith("sem_resposta_")).map((e) => e.lead_id));
  return [...ultimo.values()].filter((e) => {
    const vencido = agora.getTime() - prazoUmaHoraUtil(e.enviado_em).getTime();
    return vencido >= 0 && vencido <= TOLERANCIA_MS && !e.atendido_em && !marcados.has(e.lead_id) &&
      ![fora.avisados, fora.respondidos, fora.encerrados].some((s) => s?.has(e.lead_id));
  });
}

/**
 * Leads com mensagem humana depois do aviso: tudo que saiu para o lead e não foi envio automático do
 * agente (na fila dele, `solicitado_por` vazio), como nos contatos da equipe do Sales Performance.
 */
export function respondidosPorHumano(
  enviadas: { lead_id: string | null; contato_em: string; message_id: string }[],
  automaticas: Set<string>,
  avisoEm: Map<string, string>,
) {
  return new Set(enviadas.flatMap((e) =>
    e.lead_id && !automaticas.has(e.message_id) && Date.parse(e.contato_em) >= Date.parse(avisoEm.get(e.lead_id) ?? "")
      ? [e.lead_id] : []));
}

/** Pedido fechado antes do aviso não encerra: o cliente voltou para uma recompra e também precisa de resposta. */
export const leadEncerrado = (l: { etapa: string; qualificacao: string; conversao_em?: string | null }, avisoEm = "") =>
  l.etapa === "perdido" || l.qualificacao === "nao_qualificado" ||
  (l.etapa === "pedido_fechado" && !(Date.parse(l.conversao_em ?? "") < Date.parse(avisoEm)));

export function textoSemResposta(
  lead: { id: string; nome_contato: string; nome_empresa: string; estado: string; ramo: string; telefone_normalizado: string | null },
  enviadoEm: string,
) {
  const quando = new Date(enviadoEm);
  const fmt = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", ...o }).format(quando);
  const quem = [trechoDoAviso(lead.nome_contato || lead.nome_empresa, 80), trechoDoAviso(lead.estado, 40)]
    .filter(Boolean).join(" · ");
  return [
    "*⚠️ SEM RESPOSTA HÁ 1 H · MiMo*",
    ["*👤 Quem é*", quem, trechoDoAviso(lead.ramo, 100)].filter(Boolean).join("\n"),
    `Lead encaminhado ao grupo em ${fmt({ day: "2-digit", month: "2-digit" })} às ${fmt({ hour: "2-digit", minute: "2-digit" })} e ninguém da MiMo respondeu na conversa até agora.`,
    "*👉 O que fazer*\nResponder agora: com alguém da MiMo na conversa, a venda sai 11 vezes mais.",
    [/^\d{12,15}$/.test(lead.telefone_normalizado ?? "") ? "📲 Conversar: https://wa.me/" + lead.telefone_normalizado : "",
      "📋 Ficha: https://zapscout.com.br/mimo/leads?lead=" + lead.id].filter(Boolean).join("\n"),
  ].join("\n\n");
}
