import { z } from "zod";
import { dec, str } from "./mimo-arvore";
import { competenciaDreSchema } from "./mimo-televendas-dre";

const count = z.number().int().min(0).max(1_000_000_000).nullable();
export const indicadoresTelevendasSchema = z
  .object({
    faturamento: z
      .string()
      .regex(/^\d{1,12}(\.\d{1,2})?$/)
      .nullable(),
    clientes: count,
    capturados: count,
    qualificados: count,
    convertidos: count,
  })
  .strict();
export type IndicadoresTelevendas = z.infer<typeof indicadoresTelevendasSchema>;
export const competenciaIndicadoresSchema = z
  .object({
    competencia: competenciaDreSchema,
    orcado: indicadoresTelevendasSchema,
    realizado: indicadoresTelevendasSchema,
  })
  .strict();
type Valor = string | number | null;
const decimal = (v: Valor) => (v === null ? null : dec(String(v)));
const json = (v: bigint | null) => (v === null ? null : str(v));
function razao(n: Valor, d: Valor) {
  const a = decimal(n),
    b = decimal(d);
  return a === null || b === null || b === 0n ? null : json((a * dec("1")) / b);
}

/** Period totals must be supplied by their canonical source. Never sum daily unique-client
 * counts or percentages to invent monthly uniques/rates; the source owns cohort and identity. */
export function calcularIndicadoresTelevendas(bruto: unknown) {
  const d = competenciaIndicadoresSchema.parse(bruto);
  const comparar = (chave: keyof IndicadoresTelevendas) => {
    const m = d.orcado[chave],
      r = d.realizado[chave];
    return {
      orcado: m,
      realizado: r,
      cobertura: razao(r, m),
      desvio: m === null || r === null ? null : json(decimal(r)! - decimal(m)!),
    };
  };
  const taxas = (v: IndicadoresTelevendas) => ({
    conversao: razao(v.convertidos, v.capturados),
    qualificacao: razao(v.qualificados, v.capturados),
    fechamento: razao(v.convertidos, v.qualificados),
  });
  return {
    competencia: d.competencia,
    faturamento: comparar("faturamento"),
    clientes: comparar("clientes"),
    capturados: comparar("capturados"),
    qualificados: comparar("qualificados"),
    convertidos: comparar("convertidos"),
    ticketMedio: razao(d.realizado.faturamento, d.realizado.clientes),
    taxasPlanejadas: taxas(d.orcado),
    taxasRealizadas: taxas(d.realizado),
  };
}

/** A consolidated history retains supplied monthly totals; repeated months are an error. */
export function consolidarIndicadoresTelevendas(registros: unknown[]) {
  const meses = registros.map(calcularIndicadoresTelevendas);
  if (new Set(meses.map((m) => m.competencia)).size !== meses.length)
    throw Error("Competência duplicada no consolidado");
  return meses.sort((a, b) => a.competencia.localeCompare(b.competencia));
}
