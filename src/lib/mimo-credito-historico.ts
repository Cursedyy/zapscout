import { z } from "zod";
import { apenasDigitos, mascararDocumento } from "./mimo-credito";

/**
 * Histórico de análises de crédito por CNPJ/CPF (migração 0077). Módulo puro, compartilhado pela
 * tela e pelas server functions. Cada análise tem o arquivo da consulta e uma linha do tempo
 * append-only de decisões; nada é apagado nem sobrescrito (anular é um evento com motivo).
 */
export { apenasDigitos, mascararDocumento };

export const BUCKET_ANALISE_CREDITO = "mimo-analise-credito";
export const LIMITE_ANEXO_CREDITO_BYTES = 10 * 1024 * 1024;
export const MIGRACAO_CREDITO_PENDENTE =
  "O histórico de análise de crédito ainda não foi ativado no banco (migração 0077 pendente). Avise a administração.";

export const DECISOES_CREDITO = [
  "aguardando_decisao",
  "aprovado",
  "aprovado_com_condicao",
  "negado",
] as const;
export type DecisaoCredito = (typeof DECISOES_CREDITO)[number];
export const ROTULO_DECISAO_CREDITO: Record<DecisaoCredito, string> = {
  aguardando_decisao: "Aguardando decisão",
  aprovado: "Aprovado",
  aprovado_com_condicao: "Aprovado com condição",
  negado: "Negado",
};

export const MIMES_ANALISE_CREDITO = ["application/pdf", "image/jpeg", "image/png"] as const;
export type MimeAnaliseCredito = (typeof MIMES_ANALISE_CREDITO)[number];
export const EXTENSAO_MIME: Record<MimeAnaliseCredito, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

/** CPF (11) ou CNPJ (14 dígitos) com dígitos verificadores corretos. Mesma regra do banco. */
export function documentoValido(doc: string) {
  if (!/^(\d{11}|\d{14})$/.test(doc) || /^(\d)\1+$/.test(doc)) return false;
  const n = doc.split("").map(Number);
  if (doc.length === 11) {
    const dv = (len: number) => {
      let soma = 0;
      for (let i = 0; i < len; i++) soma += n[i] * (len + 1 - i);
      const r = (soma * 10) % 11;
      return r === 10 ? 0 : r;
    };
    return dv(9) === n[9] && dv(10) === n[10];
  }
  const pesos = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const dv = (len: number) => {
    let soma = 0;
    for (let i = 0; i < len; i++) soma += n[i] * pesos[i + 13 - len];
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === n[12] && dv(13) === n[13];
}

export const documentoAnaliseSchema = z
  .string()
  .trim()
  .max(30)
  .transform(apenasDigitos)
  .refine(
    (d) => d.length === 11 || d.length === 14,
    "Informe um CNPJ (14 dígitos) ou CPF (11 dígitos).",
  )
  .refine(documentoValido, "CNPJ/CPF inválido: confira os dígitos.");

/** Tipo real do arquivo pelos primeiros bytes (não confia na extensão nem no navegador). */
export function mimePorAssinatura(bytes: Uint8Array): MimeAnaliseCredito | null {
  if (bytes.length >= 5 && new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-")
    return "application/pdf";
  if (bytes.length >= 8 && bytes.slice(0, 8).join(",") === "137,80,78,71,13,10,26,10")
    return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "image/jpeg";
  return null;
}

/** Tipo declarado do arquivo escolhido (tipo do navegador ou extensão PDF/JPG/JPEG/PNG). */
export function mimeDoArquivo(nome: string, tipo: string): MimeAnaliseCredito | null {
  if ((MIMES_ANALISE_CREDITO as readonly string[]).includes(tipo))
    return tipo as MimeAnaliseCredito;
  const ext = nome.toLowerCase().split(".").pop();
  if (ext === "pdf") return "application/pdf";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  return null;
}

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const decisaoCampos = {
  decisao: z.enum(DECISOES_CREDITO),
  /** Centavos. Só para aprovado e aprovado com condição. */
  limite: z
    .number()
    .int()
    .min(0)
    .max(100_000_000)
    .nullish()
    .transform((v) => v ?? null),
  condicao: textoOpcional(2000),
};
type CamposDecisao = { decisao: DecisaoCredito; limite: number | null; condicao: string | null };
function validarDecisao(v: CamposDecisao, ctx: z.RefinementCtx) {
  if (v.limite !== null && v.decisao !== "aprovado" && v.decisao !== "aprovado_com_condicao")
    ctx.addIssue({
      code: "custom",
      path: ["limite"],
      message: "Limite só vale para análise aprovada.",
    });
  if (v.decisao === "aprovado_com_condicao" && !v.condicao)
    ctx.addIssue({
      code: "custom",
      path: ["condicao"],
      message: "Descreva a condição da aprovação.",
    });
}

export const prepararAnexoSchema = z.object({
  documento: documentoAnaliseSchema,
  mime: z.enum(MIMES_ANALISE_CREDITO),
  tamanho: z.number().int().min(8).max(LIMITE_ANEXO_CREDITO_BYTES),
});

export const registrarAnaliseSchema = z
  .object({
    id: z.string().uuid(),
    documento: documentoAnaliseSchema,
    clienteNome: z.string().trim().min(1, "Informe o nome ou a razão social do cliente.").max(160),
    arquivoNome: z.string().trim().min(1).max(160),
    mime: z.enum(MIMES_ANALISE_CREDITO),
    tamanho: z.number().int().min(8).max(LIMITE_ANEXO_CREDITO_BYTES),
    observacao: textoOpcional(2000),
    ...decisaoCampos,
  })
  .superRefine(validarDecisao);
export type RegistrarAnalise = z.input<typeof registrarAnaliseSchema>;

export const decidirAnaliseSchema = z
  .object({ id: z.string().uuid(), versao: z.number().int().min(1), ...decisaoCampos })
  .superRefine(validarDecisao);

export const anularAnaliseSchema = z.object({
  id: z.string().uuid(),
  versao: z.number().int().min(1),
  motivo: z.string().trim().min(5, "Explique o motivo (mínimo 5 caracteres).").max(500),
});

/** Uma linha da view mimo_analises_credito_situacao. */
export const situacaoAnaliseSchema = z.object({
  id: z.string(),
  documento: z.string(),
  cliente_nome: z.string(),
  arquivo_nome: z.string(),
  arquivo_mime: z.string(),
  arquivo_tamanho: z.number(),
  observacao: z.string().nullable(),
  registrado_por_nome: z.string(),
  registrado_em: z.string(),
  versao: z.number(),
  decisao: z.enum(DECISOES_CREDITO),
  limite_centavos: z.coerce.number().nullable(),
  condicao: z.string().nullable(),
  decidido_por_nome: z.string().nullable(),
  decidido_em: z.string().nullable(),
  anulada_motivo: z.string().nullable(),
  anulada_por_nome: z.string().nullable(),
  anulada_em: z.string().nullable(),
});
export type SituacaoAnalise = z.infer<typeof situacaoAnaliseSchema>;

export const eventoAnaliseSchema = z.object({
  analise_id: z.string(),
  versao: z.number(),
  tipo: z.enum(["registro", "decisao", "anulacao"]),
  decisao: z.enum(DECISOES_CREDITO).nullable(),
  limite_centavos: z.coerce.number().nullable(),
  condicao: z.string().nullable(),
  motivo: z.string().nullable(),
  ator_nome: z.string(),
  ator_papel: z.string(),
  criado_em: z.string(),
});
export type EventoAnalise = z.infer<typeof eventoAnaliseSchema>;
export type AnaliseComEventos = SituacaoAnalise & { eventos: EventoAnalise[] };

export type ClienteCredito = {
  documento: string;
  nome: string;
  analises: number;
  ultimaAnaliseEm: string;
  /** Situação da análise válida (não anulada) mais recente; null quando todas foram anuladas. */
  ultima: Pick<
    SituacaoAnalise,
    "decisao" | "limite_centavos" | "decidido_em" | "registrado_em"
  > | null;
};

/** Agrupa as análises por CNPJ/CPF, com a última decisão válida, mais recentes primeiro. */
export function resumirClientes(analises: SituacaoAnalise[]): ClienteCredito[] {
  const ordenadas = [...analises].sort((a, b) => b.registrado_em.localeCompare(a.registrado_em));
  const porDoc = new Map<string, ClienteCredito>();
  for (const a of ordenadas) {
    let c = porDoc.get(a.documento);
    if (!c) {
      c = {
        documento: a.documento,
        nome: a.cliente_nome,
        analises: 0,
        ultimaAnaliseEm: a.registrado_em,
        ultima: null,
      };
      porDoc.set(a.documento, c);
    }
    c.analises++;
    if (!c.ultima && !a.anulada_em)
      c.ultima = {
        decisao: a.decisao,
        limite_centavos: a.limite_centavos,
        decidido_em: a.decidido_em,
        registrado_em: a.registrado_em,
      };
  }
  return [...porDoc.values()];
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Busca por trecho do CNPJ/CPF (com ou sem máscara) ou do nome/razão social. */
export function filtrarClientes(clientes: ClienteCredito[], busca: string) {
  const termo = busca.trim();
  if (!termo) return clientes;
  const digitos = apenasDigitos(termo);
  const soDocumento = /^[\d.\-/\s]+$/.test(termo);
  if (soDocumento && digitos) return clientes.filter((c) => c.documento.includes(digitos));
  const t = semAcento(termo);
  return clientes.filter(
    (c) => semAcento(c.nome).includes(t) || (digitos.length >= 3 && c.documento.includes(digitos)),
  );
}

export const formatoDocumento = (doc: string) => mascararDocumento(doc);

/** Mensagens amigáveis para os códigos de erro das RPCs da 0077. */
export function mensagemErroCredito(mensagem: string | undefined, padrao: string) {
  const m = mensagem ?? "";
  if (m.includes("CONFLITO_VERSAO"))
    return "Outra pessoa alterou esta análise agora. A tela foi atualizada; confira e tente de novo.";
  if (m.includes("ANALISE_ANULADA")) return "Esta análise foi anulada e não recebe novas decisões.";
  if (m.includes("DECISAO_NAO_PERMITIDA"))
    return "Só administração, gestão e administrativo registram a decisão de crédito.";
  if (m.includes("ACESSO_NEGADO")) return "Acesso negado.";
  if (m.includes("DOCUMENTO_INVALIDO")) return "CNPJ/CPF inválido.";
  if (m.includes("ARQUIVO_INVALIDO")) return "O arquivo enviado não confere. Envie de novo.";
  if (m.includes("ANALISE_INEXISTENTE")) return "Análise não encontrada.";
  return padrao;
}

/** Erros de tabela/função/bucket ausentes: a migração 0077 ainda não foi aplicada. */
export const migracaoCreditoAusente = (e: { code?: string; message?: string } | null | undefined) =>
  !!e &&
  (["42P01", "PGRST205", "42883", "PGRST202"].includes(e.code ?? "") ||
    /bucket not found/i.test(e.message ?? ""));
