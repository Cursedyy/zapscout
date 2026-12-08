import { z } from "zod";
import { ROTULO_DECISAO_CREDITO, type DecisaoCredito } from "./mimo-credito-historico";

/**
 * Pedido de análise de crédito: o vendedor informa só nome, contato e valor; o financeiro faz a
 * consulta, valida os dados e decide. SQL em docs/migracoes-preparadas/mimo-credito-solicitacoes.sql.
 */
export const MIGRACAO_SOLICITACOES_PENDENTE =
  "O pedido de análise de crédito ainda não foi ativado no banco (migração pendente). Avise a administração.";

export const solicitarCreditoSchema = z.object({
  id: z.string().uuid(),
  clienteNome: z.string().trim().min(1, "Informe o nome do cliente.").max(160),
  contato: z.string().trim().min(3, "Informe um telefone, WhatsApp ou e-mail.").max(160),
  /** Centavos. */
  valor: z.number().int().min(1, "Informe o valor do pedido.").max(100_000_000),
});

export const atenderSolicitacaoSchema = z
  .object({
    id: z.string().uuid(),
    analiseId: z.string().uuid().nullable().default(null),
    motivo: z
      .string()
      .trim()
      .min(5, "Explique o motivo (mínimo 5 caracteres).")
      .max(500)
      .nullable()
      .default(null),
  })
  .refine((v) => (v.analiseId === null) !== (v.motivo === null), "Informe a análise ou o motivo.");

export type SolicitacaoCredito = {
  id: string;
  cliente_nome: string;
  contato: string;
  valor_centavos: number;
  solicitado_por_nome: string;
  criado_em: string;
  analise_id: string | null;
  encerrada_motivo: string | null;
  /** Resultado da análise ligada (só decisão, limite e condição chegam ao vendedor). */
  resultado: {
    decisao: DecisaoCredito;
    limite_centavos: number | null;
    condicao: string | null;
    anulada: boolean;
  } | null;
};

export const aguardaFinanceiro = (s: SolicitacaoCredito) => !s.analise_id && !s.encerrada_motivo;

export function situacaoSolicitacao(s: SolicitacaoCredito) {
  if (s.encerrada_motivo) return { rotulo: "Encerrado", tom: "neutro" as const };
  if (!s.analise_id) return { rotulo: "Aguardando o financeiro", tom: "neutro" as const };
  const r = s.resultado;
  if (!r || r.anulada || r.decisao === "aguardando_decisao")
    return { rotulo: "Em análise", tom: "atencao" as const };
  const tom =
    r.decisao === "aprovado"
      ? ("ativo" as const)
      : r.decisao === "negado"
        ? ("erro" as const)
        : ("atencao" as const);
  return { rotulo: ROTULO_DECISAO_CREDITO[r.decisao], tom };
}
