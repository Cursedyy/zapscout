import { z } from "zod";

export const MESES_DRE = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

type Tipo = "valor" | "total" | "pct" | "num";
/** Linhas da guia Histórico, na ordem do demonstrativo. O rótulo é o texto da coluna A da planilha. */
export const LINHAS_DRE = [
  ["receita_bruta", "Receita bruta / faturamento", "total"],
  ["descontos", "Descontos comerciais e Pix", "valor"],
  ["devolucoes", "Devoluções e cancelamentos", "valor"],
  ["icms", "ICMS próprio líquido", "valor"],
  ["pis", "PIS", "valor"],
  ["cofins", "COFINS", "valor"],
  ["icms_st", "ICMS-ST / DIFAL / FCP (quando custo da venda)", "valor"],
  ["ipi", "IPI e outros tributos sobre vendas", "valor"],
  ["cbs_ibs", "CBS / IBS líquidos (quando aplicáveis)", "valor"],
  ["receita_liquida", "Receita líquida", "total"],
  ["cmv", "CMV", "valor"],
  ["taxas_cartao", "Taxas de cartão de crédito", "valor"],
  ["lucro_bruto", "Lucro bruto", "total"],
  ["margem_bruta", "Margem bruta", "pct"],
  ["fretes", "Fretes e logística variável", "valor"],
  ["comissoes", "Comissões e encargos variáveis", "valor"],
  ["bonificacoes", "Bonificações a custo", "valor"],
  ["inadimplencia", "Provisão inadimplência operacional", "valor"],
  ["outras_variaveis", "Outras despesas variáveis", "valor"],
  ["margem_contribuicao", "Margem de contribuição (R$)", "total"],
  ["margem_contribuicao_pct", "Margem de contribuição (%)", "pct"],
  ["brindes", "Investimento em brindes", "valor"],
  ["captacao_leads", "Investimento para captação de leads", "valor"],
  ["salarios", "Salários e encargos fixos", "valor"],
  ["consultorias", "Consultorias e serviços", "valor"],
  ["sistemas", "CRM, sistemas e ferramentas", "valor"],
  ["rateios", "Rateios administrativos e operacionais", "valor"],
  ["outras_fixas", "Outras despesas fixas", "valor"],
  ["antecipacao", "Antecipação de recebíveis (taxas)", "valor"],
  ["ebitda", "EBITDA gerencial ajustado", "total"],
  ["margem_ebitda", "Margem EBITDA gerencial ajustado", "pct"],
  ["depreciacao", "Depreciação e amortização", "valor"],
  ["ebit", "EBIT / resultado operacional", "total"],
  ["receitas_financeiras", "Receitas financeiras", "valor"],
  ["antes_ir", "Resultado antes de IRPJ e CSLL", "total"],
  ["irpj", "IRPJ – provisão mensal", "valor"],
  ["irpj_adicional", "Adicional de IRPJ – provisão mensal", "valor"],
  ["csll", "CSLL – provisão mensal", "valor"],
  ["resultado_liquido", "Resultado líquido gerencial (R$)", "total"],
  ["margem_liquida", "Margem líquida (%)", "pct"],
  ["carga_tributaria", "Carga tributária total (R$)", "valor"],
  ["carga_tributaria_pct", "Carga tributária efetiva (%)", "pct"],
  ["clientes", "Clientes únicos faturados", "num"],
] as const satisfies readonly (readonly [string, string, Tipo])[];
export type ChaveDre = (typeof LINHAS_DRE)[number][0];

const coluna = z.record(z.string().max(40), z.number().finite().nullable());
const mesSchema = z.object({
  orcado: coluna,
  realizado: coluna,
  /** Tributos sem valor nem taxa na planilha (coluna realizado). */
  pendentes: z.number().int().min(0).nullable(),
});
export const dreSchema = z.object({
  ano: z.number().int().min(2020).max(2100),
  /** Chave "1" a "12"; só meses com faturamento orçado ou realizado. */
  meses: z.record(z.string().regex(/^([1-9]|1[0-2])$/), mesSchema),
});
export type Dre = z.infer<typeof dreSchema>;

const texto = (v: unknown) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
const numero = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Lê a guia Histórico: cada mês ocupa duas colunas, Orçado e Realizado. */
export function lerHistoricoDre(rows: unknown[][]): Dre {
  const cab = rows.findIndex(
    (r) => r.some((c) => texto(c) === "jan") && r.some((c) => texto(c) === "dez"),
  );
  const ano = numero(rows.find((r) => texto(r[0]) === "ano de referencia")?.[1]);
  if (cab < 0 || ano === null)
    throw Error("Guia Histórico fora do modelo: não achei o ano ou os meses.");
  // Os rótulos se repetem nos blocos de parâmetros mais abaixo: vale a primeira ocorrência.
  const linha = (rotulo: string) => rows.find((r, i) => i > cab && texto(r[0]) === texto(rotulo));
  const linhas = LINHAS_DRE.map(([chave, rotulo]) => {
    const r = linha(rotulo);
    if (!r) throw Error(`Guia Histórico fora do modelo: falta a linha "${rotulo}".`);
    return [chave, r] as const;
  });
  const pendentes = linha("Tributos pendentes de preenchimento");
  const meses: Dre["meses"] = {};
  MESES_DRE.forEach((nome, i) => {
    const col = rows[cab].findIndex((c) => texto(c) === texto(nome));
    if (col < 0) throw Error(`Guia Histórico fora do modelo: falta o mês ${nome}.`);
    const ler = (c: number): Record<string, number | null> =>
      Object.fromEntries(linhas.map(([k, r]) => [k, numero(r[c])]));
    const orcado = ler(col);
    const realizado = ler(col + 1);
    if (orcado.receita_bruta === null && realizado.receita_bruta === null) return;
    meses[String(i + 1)] = { orcado, realizado, pendentes: numero(pendentes?.[col + 1]) };
  });
  if (!Object.keys(meses).length)
    throw Error("A planilha não tem nenhum mês com faturamento preenchido.");
  return dreSchema.parse({ ano, meses });
}

export async function lerPlanilhaDre(file: File): Promise<Dre> {
  if (file.size > 5 * 1024 * 1024) throw Error("Use um arquivo de até 5 MB.");
  const { default: ler, readSheetNames } = await import("read-excel-file");
  const aba = (await readSheetNames(file)).find((n) => texto(n) === "historico");
  if (!aba) throw Error('A planilha não tem a guia "Histórico".');
  return lerHistoricoDre((await ler(file, { sheet: aba })) as unknown[][]);
}
