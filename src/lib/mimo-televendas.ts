import { z } from "zod";
import {
  calcularDre,
  competenciaDreSchema,
  documentoDreSchema,
  ENTRADAS_DRE,
  METAS_PERCENTUAIS_DRE,
  TRIBUTOS_DRE,
} from "./mimo-televendas-dre";
import {
  indicadoresTelevendasSchema,
  type IndicadoresTelevendas,
} from "./mimo-televendas-indicadores";
import { limitesMes } from "./mimo-periodo";
import { diaLocal } from "./mimo-dashboard";
import { contaNasVendas } from "./mimo-pedido";
import { conversaoCanonica } from "./mimo-comercial-v2";

export const podeGerirTelevendas = (papel: string) =>
  papel === "administrador" || papel === "gestor";
export type PeriodoTele = {
  chave: string;
  inicio: string;
  fim: string;
  tipo: "mes" | "semana" | "dia";
};
export function periodosTelevendas(competencia: string): PeriodoTele[] {
  competenciaDreSchema.parse(competencia);
  const { inicio, fim } = limitesMes(competencia);
  const dias: PeriodoTele[] = [],
    semanas = new Map<string, PeriodoTele>();
  for (let t = Date.parse(inicio); t <= Date.parse(fim); t += 86400000) {
    const data = new Date(t),
      iso = data.toISOString().slice(0, 10);
    const segunda = new Date(t - ((data.getUTCDay() + 6) % 7) * 86400000)
      .toISOString()
      .slice(0, 10);
    dias.push({ chave: `dia:${iso}`, inicio: iso, fim: iso, tipo: "dia" });
    const s = semanas.get(segunda);
    if (s) s.fim = iso;
    else
      semanas.set(segunda, { chave: `semana:${segunda}`, inicio: iso, fim: iso, tipo: "semana" });
  }
  return [{ chave: `mes:${inicio}`, inicio, fim, tipo: "mes" }, ...semanas.values(), ...dias];
}
export const indicadoresVazios = (): IndicadoresTelevendas => ({
  faturamento: null,
  clientes: null,
  capturados: null,
  qualificados: null,
  convertidos: null,
});
export const metasTelevendasSchema = z
  .record(z.string().regex(/^(mes|semana|dia):\d{4}-\d{2}-\d{2}$/), indicadoresTelevendasSchema)
  .refine((v) => Object.keys(v).length <= 38, "Metas excedem os períodos do mês");
export type MetasTelevendas = z.infer<typeof metasTelevendasSchema>;
export const salvarTelevendasSchema = z
  .object({
    competencia: competenciaDreSchema,
    versao: z.number().int().min(0).max(1_000_000),
    documento: documentoDreSchema,
    metas: metasTelevendasSchema,
    fonte: z.string().trim().min(3).max(500),
    motivo: z.string().trim().max(500).default(""),
  })
  .strict()
  .superRefine((d, c) => {
    if (d.documento.competencia !== d.competencia)
      c.addIssue({ code: "custom", message: "Competências diferentes" });
    const chaves = new Set(periodosTelevendas(d.competencia).map((p) => p.chave));
    if (Object.keys(d.metas).some((k) => !chaves.has(k)))
      c.addIssue({ code: "custom", message: "Meta fora da competência" });
  });
export const validarTelevendasSchema = z
  .object({
    competencia: competenciaDreSchema,
    versao: z.number().int().positive().max(1_000_000),
    responsavelFinanceiro: z.string().trim().min(3).max(200),
    comprovacao: z.string().trim().min(5).max(1000),
  })
  .strict();
export type SalvarTelevendas = z.infer<typeof salvarTelevendasSchema>;
export type ValidarTelevendas = z.infer<typeof validarTelevendasSchema>;

/** Completeness is about inputs, not undefined ratios in a zero-revenue month. */
export function pendenciasValidacaoTelevendas(bruto: unknown) {
  const d = documentoDreSchema.parse(bruto),
    faltas: string[] = [];
  for (const tipo of ["orcado", "realizado"] as const) {
    const lado = d[tipo];
    if (lado.valores.receitaBruta == null) faltas.push(`${tipo}.receitaBruta`);
    if (lado.clientes === null) faltas.push(`${tipo}.clientes`);
    for (const t of TRIBUTOS_DRE)
      if (lado.tributos[t]?.apurado == null && lado.tributos[t]?.taxa == null)
        faltas.push(`${tipo}.${t}`);
    if (tipo === "realizado") {
      for (const k of ENTRADAS_DRE)
        if (lado.valores[k] == null && k !== "receitaBruta") faltas.push(`${tipo}.${k}`);
    } else {
      if (lado.margemAntesDeducoes === null) faltas.push(`${tipo}.margemAntesDeducoes`);
      for (const k of METAS_PERCENTUAIS_DRE)
        if (lado.metasPercentuais[k] == null) faltas.push(`${tipo}.${k}`);
    }
  }
  // Run the same canonical calculation before a save or validation.
  calcularDre(d);
  return faltas;
}

export type PedidoOperacional = {
  id: string;
  lead_id: string | null;
  total: number;
  status: string;
  created_at: string;
  amostra?: unknown;
};
export type LeadOperacional = { id: string; entrada_em: string; qualificacao: string };
export type ConversaoOperacional = {
  id: string;
  lead_id: string;
  status: string;
  total: number;
  primeira_confirmacao: string | null;
};
const reais = (c: bigint) => `${c / 100n}.${(c % 100n).toString().padStart(2, "0")}`;
export function montarOperacionalTelevendas(
  competencia: string,
  pedidos: PedidoOperacional[],
  leads: LeadOperacional[],
  conversoes: ConversaoOperacional[],
) {
  const { inicio, fim } = limitesMes(competencia);
  const dentro = (iso: string, de: string, ate: string) => {
    const dia = diaLocal(iso);
    return dia >= de && dia <= ate;
  };
  const vendas = pedidos.filter(
    (p) =>
      dentro(p.created_at, inicio, fim) &&
      !["rascunho", "cancelado"].includes(p.status) &&
      contaNasVendas(p.amostra),
  );
  if (
    new Set(pedidos.map((p) => p.id)).size !== pedidos.length ||
    new Set(leads.map((l) => l.id)).size !== leads.length ||
    new Set(conversoes.map((p) => p.id)).size !== conversoes.length
  )
    throw Error("Consulta operacional duplicada; atualize os dados.");
  if (vendas.some((p) => !Number.isSafeInteger(p.total) || p.total < 0))
    throw Error("Valor operacional indisponível.");
  return periodosTelevendas(competencia).map((periodo) => {
    const ps = vendas.filter((p) => dentro(p.created_at, periodo.inicio, periodo.fim));
    const ls = leads.filter((l) => dentro(l.entrada_em, periodo.inicio, periodo.fim));
    const semCliente = ps.filter((p) => !p.lead_id).length;
    const conversao = conversaoCanonica(
      ls.map((l) => ({ ...l, origem: "", campanha_origem: "" })),
      conversoes,
      `${inicio}T00:00:00-03:00`,
      `${fim}T23:59:59.999-03:00`,
    );
    const realizado: IndicadoresTelevendas = {
      faturamento: reais(ps.reduce((s, p) => s + BigInt(p.total), 0n)),
      // No invented customer identity for orders lacking a canonical lead.
      clientes: semCliente ? null : new Set(ps.map((p) => p.lead_id)).size,
      capturados: ls.length,
      qualificados: ls.filter((l) => l.qualificacao === "qualificado").length,
      convertidos: conversao.clientes,
    };
    return {
      ...periodo,
      realizado: indicadoresTelevendasSchema.parse(realizado),
      pedidos: ps.length,
      pedidosSemCliente: semCliente,
    };
  });
}
export type OperacionalTelevendas = ReturnType<typeof montarOperacionalTelevendas>;
