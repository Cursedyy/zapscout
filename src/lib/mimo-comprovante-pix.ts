import { z } from "zod";
import { MIMES_ANALISE_CREDITO, EXTENSAO_MIME } from "./mimo-credito-historico";

export const BUCKET_COMPROVANTE_PIX = "mimo-comprovante-pix";
export const TAMANHO_MAXIMO_COMPROVANTE = 10 * 1024 * 1024;
export const MIGRACAO_COMPROVANTE_PENDENTE =
  "O anexo de comprovante ainda não foi ativado no banco (mimo-comprovante-pix.sql pendente). Avise a administração.";

export const pedidoComprovanteSchema = z.object({ pedidoId: z.string().uuid() }).strict();
/** Nome gravado no bucket: <uuid>__<nome sem acentos>.<extensão>. Também barra caminhos forjados. */
export const arquivoComprovanteSchema = z
  .string()
  .regex(/^[0-9a-f-]{36}__[A-Za-z0-9_-]{1,80}\.(pdf|jpg|png)$/, "Arquivo inválido.");
/** Leitura em lote do Painel de pedidos: uma chamada para os pedidos da página. */
export const MAXIMO_PEDIDOS_COMPROVANTES = 50;
export const pedidosComprovanteSchema = z
  .object({ pedidoIds: z.array(z.string().uuid()).max(MAXIMO_PEDIDOS_COMPROVANTES) })
  .strict();
export type ComprovantePedido = { arquivo: string; enviadoEm: string | null };
export const itemComprovanteSchema = pedidoComprovanteSchema
  .extend({ arquivo: arquivoComprovanteSchema })
  .strict();
export const prepararComprovanteSchema = pedidoComprovanteSchema
  .extend({
    nome: z.string().min(1).max(300),
    mime: z.enum(MIMES_ANALISE_CREDITO),
    tamanho: z
      .number()
      .int()
      .positive()
      .max(TAMANHO_MAXIMO_COMPROVANTE, "O arquivo passa de 10 MB."),
  })
  .strict();

export function nomeArquivoComprovante(
  id: string,
  nome: string,
  mime: (typeof MIMES_ANALISE_CREDITO)[number],
) {
  const base = nome
    .replace(/\.[^.]*$/, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .slice(0, 80);
  return `${id}__${base || "comprovante"}.${EXTENSAO_MIME[mime]}`;
}

export const nomeExibidoComprovante = (arquivo: string) => arquivo.replace(/^[0-9a-f-]{36}__/, "");
