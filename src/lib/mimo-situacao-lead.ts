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

export function contagemVazia(): ContagemSituacao {
  return Object.fromEntries(
    Object.keys(SITUACOES_LEAD).map((s) => [s, { total: 0, metaAds: 0 }]),
  ) as ContagemSituacao;
}
