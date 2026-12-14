import { z } from "zod";

/**
 * Central de disparos (WhatsApp > Central de disparos): regras puras usadas pela tela e pelo
 * servidor. O banco (migração 0097) confere de novo tudo o que é gravado.
 */

/** Janela de envio: dias ISO (1 = segunda) e horas de São Paulo, fim exclusivo. */
export type Janela = { dias: number[]; inicio: number; fim: number };
/** A regra geral da prospecção: segunda a sexta, 9h às 18h. A janela só estreita. */
export const REGRA_GERAL: Janela = { dias: [1, 2, 3, 4, 5], inicio: 9, fim: 18 };
export const NOMES_DIAS = ["", "seg", "ter", "qua", "qui", "sex", "sáb", "dom"] as const;

export const janelaSchema = z
  .object({
    dias: z
      .array(z.number().int().min(1).max(5))
      .min(1)
      .max(5)
      .transform((d) => [...new Set(d)].sort((a, b) => a - b)),
    inicio: z.number().int().min(9).max(17),
    fim: z.number().int().min(10).max(18),
  })
  .strict()
  .refine((j) => j.inicio < j.fim, "A hora final precisa ser depois da inicial.");

export function descreverJanela(j: Janela | null | undefined) {
  if (!j) return "Seg a sex, 9h às 18h (regra geral)";
  const dias = j.dias.length === 5 ? "Seg a sex" : j.dias.map((d) => NOMES_DIAS[d]).join(", ");
  return `${dias.charAt(0).toUpperCase()}${dias.slice(1)}, ${j.inicio}h às ${j.fim}h`;
}

const uuid = z.string().uuid();
export const configurarChipSchema = z
  .object({
    vinculoId: uuid,
    apelido: z.string().trim().max(40).optional(),
    pausado: z.boolean().optional(),
    janela: janelaSchema.nullable().optional(),
    redesAgente: z.boolean().optional(),
    aquecimento: z.boolean().optional(),
  })
  .strict()
  .refine(
    (d) =>
      d.apelido !== undefined ||
      d.pausado !== undefined ||
      d.janela !== undefined ||
      d.redesAgente !== undefined ||
      d.aquecimento !== undefined,
    "Nada para alterar.",
  );
export const aposentarChipSchema = z
  .object({ vinculoId: uuid, confirmacao: z.string().trim().max(20) })
  .strict();

/** Últimos 4 dígitos do número: é o "nome" do chip para quem opera. */
export const finalNumero = (numero: string) => numero.replace(/\D/g, "").slice(-4);

export type StatusChip = "conectado" | "desconectado" | "desconhecido";
export type EstadoEnvioChip = {
  estado: string;
  motivo: string;
  reservado_em: string | null;
  saiu_em: string | null;
};
export type Risco = { nivel: "baixo" | "medio" | "alto"; motivos: string[] };

/**
 * Sinal de risco de bloqueio do chip. Alto: caiu, 3 recusas seguidas ou muita gente pedindo
 * SAIR. Médio: alguma recusa recente, falha no aquecimento ou limite acima de 10/dia.
 */
export function riscoChip(c: {
  status: StatusChip;
  /** Envios do chip, do mais recente para o mais antigo. */
  envios: EstadoEnvioChip[];
  falhasAquecimento24h: number;
  limite: number;
  agora: Date;
}): Risco {
  const motivos: string[] = [];
  let nivel: Risco["nivel"] = "baixo";
  const subir = (n: Risco["nivel"], motivo: string) => {
    motivos.push(motivo);
    if (n === "alto" || (n === "medio" && nivel === "baixo")) nivel = n;
  };
  if (c.status === "desconectado") subir("alto", "WhatsApp desconectado");
  const feitos = c.envios.filter((e) => e.estado !== "pendente" && e.estado !== "pulada");
  let seguidas = 0;
  for (const e of feitos) {
    if (e.estado !== "falha") break;
    seguidas += 1;
  }
  if (seguidas >= 3) subir("alto", `${seguidas} recusas seguidas`);
  const semana = c.agora.getTime() - 7 * 86_400_000;
  const recentes = feitos.filter((e) => e.reservado_em && Date.parse(e.reservado_em) >= semana);
  const enviados = recentes.filter((e) => e.estado === "enviada" || e.estado === "incerta").length;
  const sairam = recentes.filter((e) => e.saiu_em).length;
  if (enviados >= 5 && sairam / enviados >= 0.2)
    subir("alto", `${sairam} de ${enviados} pediram SAIR na semana`);
  const falhas24 = feitos.filter(
    (e) =>
      e.estado === "falha" &&
      e.reservado_em &&
      Date.parse(e.reservado_em) >= c.agora.getTime() - 86_400_000,
  ).length;
  if (falhas24 > 0 && seguidas < 3) subir("medio", `${falhas24} recusa(s) nas últimas 24 h`);
  if (c.falhasAquecimento24h > 0)
    subir("medio", `${c.falhasAquecimento24h} falha(s) no aquecimento em 24 h`);
  if (c.limite > 10) subir("medio", `Limite de ${c.limite}/dia (acima de 10)`);
  return { nivel, motivos };
}

/* ---------- Campanhas (migração 0098) ---------- */

/** Faixa segura do limite diário por chip; acima de AVISO a tela alerta o risco. */
export const LIMITE = { min: 1, max: 40, aviso: 10 } as const;

/** Problema do texto da campanha (o banco confere de novo): precisa do SAIR e nunca traz preço. */
export function problemaMensagem(texto: string) {
  const t = texto.trim();
  if (t.length < 20 || t.length > 1500) return "A mensagem precisa ter de 20 a 1.500 letras.";
  if (!/sair/i.test(t)) return "A mensagem precisa dizer como sair (responda SAIR).";
  if (/r\s*\$/i.test(t)) return "A mensagem não pode ter preço (R$).";
  return "";
}

const campanhaId = z.object({ campanhaId: uuid });
export const estadoCampanhaSchema = campanhaId
  .extend({ estado: z.enum(["ativa", "pausada"]) })
  .strict();
export const editarCampanhaSchema = campanhaId
  .extend({
    nome: z.string().trim().min(2).max(120).optional(),
    mensagem: z
      .string()
      .trim()
      .refine((m) => !problemaMensagem(m), { message: "Mensagem inválida." })
      .optional(),
    limiteDiario: z.number().int().min(LIMITE.min).max(LIMITE.max).optional(),
    janela: janelaSchema.nullable().optional(),
    /** A tela pede confirmação para mudar o limite. */
    confirmado: z.boolean(),
  })
  .strict()
  .refine(
    (d) =>
      d.nome !== undefined ||
      d.mensagem !== undefined ||
      d.limiteDiario !== undefined ||
      d.janela !== undefined,
    "Nada para alterar.",
  );
/** Imagem da campanha (migração 0100): vai na mesma mensagem, com o texto como legenda. */
export const BUCKET_IMAGEM_DISPARO = "mimo-disparo-imagens";
export const IMAGEM_DISPARO_MAX = 5 * 1024 * 1024;
const mimeImagem = z.enum(["image/jpeg", "image/png"]);
export const prepararImagemCampanhaSchema = campanhaId
  .extend({ mime: mimeImagem, tamanho: z.number().int().min(1).max(IMAGEM_DISPARO_MAX) })
  .strict();
export const imagemCampanhaSchema = campanhaId
  .extend({
    /** Nome do arquivo enviado; null tira a imagem. */
    arquivo: z
      .string()
      .regex(/^[0-9a-f-]{36}\.(jpg|png)$/)
      .nullable(),
  })
  .strict();
/** Confere pelos primeiros bytes se o arquivo é mesmo JPG ou PNG. */
export function imagemValida(b: Uint8Array) {
  const jpg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  return jpg || png;
}

export const trocarChipCampanhaSchema = campanhaId.extend({ vinculoId: uuid }).strict();
export const moverFilaSchema = z
  .object({ origemId: uuid, destinoId: uuid, quantidade: z.number().int().min(1).max(5000) })
  .strict();
export const dividirFilaSchema = campanhaId
  .extend({ vinculos: z.array(uuid).min(2).max(10), confirmado: z.boolean() })
  .strict();
export const encerrarCampanhaSchema = campanhaId.extend({ confirmado: z.boolean() }).strict();

/** Partes iguais, alternando na ordem da fila: a 1ª parte fica com o chip da campanha. */
export function partesDivisao(fila: number, chips: number) {
  return Array.from(
    { length: chips },
    (_, i) => Math.floor(fila / chips) + (i < fila % chips ? 1 : 0),
  );
}

/* ---------- Lista de SAIR e aquecimento (migração 0099) ---------- */

/** Sair da lista de SAIR só com o pedido explícito do contato, descrito na justificativa. */
export const removerSairSchema = z
  .object({
    telefone: z.string().regex(/^55[1-9][0-9][0-9]{8,9}$/),
    justificativa: z.string().trim().min(15).max(300),
    /** Os 4 últimos dígitos, digitados para confirmar. */
    confirmacao: z.string().trim().max(20),
  })
  .strict();
export const aquecimentoAteSchema = z
  .object({ ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
  .strict();
