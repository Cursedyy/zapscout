import { z } from "zod";

export const CHAVE_FEEDBACKS_MIMO = ["mimo-feedbacks"] as const;
export const FEEDBACK_TITULO_MAX = 100;
export const FEEDBACK_MENSAGEM_MAX = 2000;

export const estadosFeedbackMimo = ["recebido", "em_analise", "concluido", "arquivado"] as const;
const estadoSchema = z.enum(estadosFeedbackMimo);
export type EstadoFeedbackMimo = z.infer<typeof estadoSchema>;

export const rotuloFeedbackMimo: Record<EstadoFeedbackMimo, string> = {
  recebido: "Recebido",
  em_analise: "Em análise",
  concluido: "Concluído",
  arquivado: "Arquivado",
};

export const cursorFeedbackMimoSchema = z.object({
  id: z.string().uuid(),
  created_at: z.string().datetime({ offset: true }),
}).strict();
export type CursorFeedbackMimo = z.infer<typeof cursorFeedbackMimoSchema>;

export const novoFeedbackMimoSchema = z.object({
  id: z.string().uuid(),
  titulo: z.string().trim().min(1).max(FEEDBACK_TITULO_MAX),
  mensagem: z.string().trim().min(1).max(FEEDBACK_MENSAGEM_MAX),
}).strict();

export const BUCKET_FEEDBACK_ANEXOS = "mimo-feedback-anexos";
export const FEEDBACK_ANEXOS_MAX = 5;
export const FEEDBACK_ANEXO_BYTES = 20 * 1024 * 1024;

export const prepararAnexoFeedbackSchema = z.object({
  feedbackId: z.string().uuid(),
  posicao: z.number().int().min(0).max(FEEDBACK_ANEXOS_MAX - 1),
  nome: z.string().min(1).max(500),
}).strict();

export const baixarAnexoFeedbackSchema = z.object({
  feedbackId: z.string().uuid(),
  arquivo: z.string().min(1).max(200).regex(/^[0-4]_[A-Za-z0-9._ -]+$/),
}).strict();

/** Nome aceito como chave no Storage: sem acentos nem separadores, preservando a extensão. */
export function nomeAnexoFeedback(posicao: number, nome: string) {
  const limpo = nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9._ -]/g, "_")
    .slice(-120);
  return `${posicao}_${limpo || "arquivo"}`;
}

export const alterarFeedbackMimoSchema = z.object({
  id: z.string().uuid(),
  estado: estadoSchema,
  versao: z.number().int().positive(),
}).strict();

export const lerEstadoFeedbackMimo = (estado: string) => estadoSchema.parse(estado);

export const TIPO_AVISO_FEEDBACK_CONCLUIDO = "feedback_concluido";
/**
 * Aviso no sino para quem enviou o feedback, quando ele passa a concluído (pedido de 08/12/2026).
 * Não avisa de novo um feedback que já estava concluído nem a própria pessoa que o concluiu.
 */
export function avisoFeedbackConcluido(f: {
  estado: string;
  novoEstado: string;
  titulo: string;
  criado_por: string;
  alteradoPor: string;
}) {
  if (f.novoEstado !== "concluido" || f.estado === "concluido") return null;
  if (!f.criado_por || f.criado_por === f.alteradoPor) return null;
  const titulo = f.titulo.trim().replace(/\s+/g, " ");
  const curto = titulo.length > 80 ? `${titulo.slice(0, 79).trimEnd()}…` : titulo;
  return {
    user_id: f.criado_por,
    tipo: TIPO_AVISO_FEEDBACK_CONCLUIDO,
    titulo: "Seu feedback foi concluído 🎉",
    descricao: `"${curto}" já está no painel. Obrigado por ajudar a melhorar a MiMo! Toque para ver.`,
    link: "/mimo/feedbacks",
  };
}
