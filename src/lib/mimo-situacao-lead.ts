/** Situação do lead, calculada na leitura. Nunca grava nem altera a etapa do cadastro. */
export const SITUACOES_LEAD = {
  novo: "Novo",
  contato_realizado: "Contato realizado",
  em_negociacao: "Em negociação",
  parado: "Parado",
  cliente: "Cliente",
  perdido: "Perdido",
} as const;
export type SituacaoLead = keyof typeof SITUACOES_LEAD;

export const DIAS_LEAD_PARADO = 3;
const MS_PARADO = DIAS_LEAD_PARADO * 86_400_000;

export type SinaisLead = {
  etapa?: string | null;
  qualificacao?: string | null;
  ultimoContatoEm?: string | null;
  foiRespondido: boolean;
  temPedidoConfirmado: boolean;
};

export function situacaoLead(l: SinaisLead, agora: number): SituacaoLead {
  if (l.temPedidoConfirmado || l.etapa === "pedido_fechado") return "cliente";
  if (l.etapa === "perdido") return "perdido";
  const negociando = l.etapa === "em_negociacao" || l.qualificacao === "qualificado";
  // Lead nunca respondido continua "Novo": é pendência da equipe, não silêncio do cliente.
  if (!negociando && !l.foiRespondido && l.etapa !== "contato_realizado") return "novo";
  if (l.ultimoContatoEm && agora - Date.parse(l.ultimoContatoEm) > MS_PARADO) return "parado";
  return negociando ? "em_negociacao" : "contato_realizado";
}

export type ContagemSituacao = Record<SituacaoLead, { total: number; metaAds: number }>;

export type LeadContado = {
  id: string;
  empresa_id: string;
  entrada_em: string;
  origem?: string | null;
  etapa?: string | null;
  qualificacao?: string | null;
  ultimo_contato_whatsapp_em?: string | null;
};
export type EventoContado = { lead_id: string | null; empresa_id: string; direcao: string; contato_em: string };
export type PedidoContado = { lead_id: string; empresa_id: string; status: string };

const STATUS_COMPRA = ["confirmado", "faturado", "enviado", "entregue"];

/** Sinais devem vir sem corte no fim do período: a situação é a de hoje. */
export function contarSituacoes(
  empresa: string,
  leads: LeadContado[],
  eventos: EventoContado[],
  pedidos: PedidoContado[],
  agora: number,
): ContagemSituacao {
  const respondidos = new Set<string>();
  const ultimo = new Map<string, number>();
  for (const e of eventos) {
    if (e.empresa_id !== empresa || !e.lead_id) continue;
    if (e.direcao === "enviada") respondidos.add(e.lead_id);
    ultimo.set(e.lead_id, Math.max(ultimo.get(e.lead_id) ?? 0, Date.parse(e.contato_em)));
  }
  const compradores = new Set(
    pedidos.filter((p) => p.empresa_id === empresa && STATUS_COMPRA.includes(p.status)).map((p) => p.lead_id),
  );
  const contagem = Object.fromEntries(
    Object.keys(SITUACOES_LEAD).map((s) => [s, { total: 0, metaAds: 0 }]),
  ) as ContagemSituacao;
  for (const lead of new Map(leads.filter((l) => l.empresa_id === empresa).map((l) => [l.id, l])).values()) {
    // Sem mensagem registrada, o silêncio conta desde a entrada do lead.
    const ultimoContato = Math.max(
      Date.parse(lead.entrada_em),
      Date.parse(lead.ultimo_contato_whatsapp_em ?? lead.entrada_em),
      ultimo.get(lead.id) ?? 0,
    );
    const item = contagem[situacaoLead({
      etapa: lead.etapa,
      qualificacao: lead.qualificacao,
      ultimoContatoEm: new Date(ultimoContato).toISOString(),
      foiRespondido: respondidos.has(lead.id),
      temPedidoConfirmado: compradores.has(lead.id),
    }, agora)];
    item.total++;
    if (lead.origem === "meta_ads") item.metaAds++;
  }
  return contagem;
}
