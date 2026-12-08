import { z } from "zod";

/**
 * Metas (orçado) dos indicadores dos dashboards MiMo, guardadas por mês em `mimo_metas_indicadores`
 * (SQL preparado em docs/migracoes-preparadas/mimo-metas-indicadores.sql). Objeto plano chave → número:
 * dinheiro em centavos, contagens inteiras. Os valores ficam só no banco; o repositório é público.
 */
export const chaveMetaSchema = z.string().regex(/^[a-z][a-z0-9_]{1,40}(:\d{4}-\d{2}-\d{2})?$/);
const valorMeta = z.number().min(0).max(9_999_999_999_999);
export const metasIndicadoresSchema = z.record(chaveMetaSchema, valorMeta);
export type MetasIndicadores = z.infer<typeof metasIndicadoresSchema>;

export const competenciaMetaSchema = z.iso.date().regex(/-01$/);
export const salvarMetasIndicadoresSchema = z
  .object({
    competencia: competenciaMetaSchema,
    versao: z.number().int().min(0),
    /** Só as chaves do painel que está salvando; `null` apaga a meta. */
    metas: z.record(chaveMetaSchema, valorMeta.nullable()).refine((m) => Object.keys(m).length <= 400),
  })
  .strict();

export type TipoCampoMeta = "moeda" | "inteiro";
export type CampoMeta = { chave: string; rotulo: string; tipo: TipoCampoMeta; ajuda?: string };

/** Metas de Tele Vendas, por dia, como na planilha modelo (o faturamento vem das Vendas diárias). */
export const CAMPOS_METAS_TELEVENDAS: CampoMeta[] = [
  { chave: "tv_investimento_dia", rotulo: "Investimento por dia", tipo: "moeda", ajuda: "Todos os dias do mês." },
  { chave: "tv_clientes_dia", rotulo: "Clientes por dia útil", tipo: "inteiro", ajuda: "Só dias úteis." },
  { chave: "tv_capturados_dia", rotulo: "Leads capturados por dia", tipo: "inteiro", ajuda: "Todos os dias do mês." },
  { chave: "tv_qualificados_dia", rotulo: "Leads qualificados por dia", tipo: "inteiro", ajuda: "Todos os dias do mês." },
  { chave: "tv_convertidos_dia", rotulo: "Leads convertidos por dia", tipo: "inteiro", ajuda: "Todos os dias do mês." },
];

/** Linha do banco mais recente até a competência pedida: do próprio mês ou herdada de um mês anterior. */
export function resolverMetasDoMes(
  competencia: string,
  linha: { competencia: string; versao: number; metas: unknown } | null,
) {
  if (!linha) return { metas: {} as MetasIndicadores, versao: 0, herdadaDe: null as string | null };
  const lidas = metasIndicadoresSchema.safeParse(linha.metas);
  const todas = lidas.success ? lidas.data : {};
  if (linha.competencia === competencia) return { metas: todas, versao: linha.versao, herdadaDe: null };
  // Metas com data (lançamentos de um dia) não passam para o mês seguinte.
  const metas = Object.fromEntries(Object.entries(todas).filter(([chave]) => !chave.includes(":")));
  return { metas, versao: 0, herdadaDe: linha.competencia };
}

/**
 * Primeira gravação de um mês: a linha nova passa a valer no lugar da herdada, então leva junto as metas
 * herdadas. Sem isso, lançar um dia do Site no começo do mês esconderia as metas dos outros painéis.
 */
export const comMetasHerdadas = (
  enviadas: Record<string, number | null>,
  atual: { metas: MetasIndicadores; herdadaDe: string | null },
) => (atual.herdadaDe ? { ...atual.metas, ...enviadas } : enviadas);

/** Texto do campo → valor guardado (centavos ou inteiro); vazio vira `null` (sem meta); inválido, `undefined`. */
export function lerCampoMeta(texto: string, tipo: TipoCampoMeta): number | null | undefined {
  const s = texto.trim();
  if (!s) return null;
  if (tipo === "inteiro") return /^\d{1,3}(\.\d{3})+$|^\d+$/.test(s) ? Number(s.replace(/\./g, "")) : undefined;
  if (!/^(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(s)) return undefined;
  const [inteiro, fracao = ""] = s.replace(/\./g, "").split(",");
  return Number(inteiro) * 100 + Number(fracao.padEnd(2, "0"));
}

/** Valor guardado → texto do campo. */
export function textoCampoMeta(valor: number | undefined, tipo: TipoCampoMeta) {
  if (valor === undefined) return "";
  if (tipo === "inteiro") return String(Math.round(valor));
  return (valor / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
