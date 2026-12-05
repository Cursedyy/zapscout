import { z } from "zod";
import { dec, str } from "./mimo-arvore";

// Same fixed-decimal convention as Árvore Comercial; JSON carries decimal strings.
const SCALE = dec("1");
const decimal = z.string().regex(/^\d{1,12}(\.\d{1,12})?$/, "Valor decimal inválido");
const money = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, "Informe reais com até duas casas decimais");
export const competenciaDreSchema = z.string().regex(/^(19|20|21)\d{2}-(0[1-9]|1[0-2])-01$/);

export const TRIBUTOS_DRE = [
  "icms",
  "pis",
  "cofins",
  "stDifalFcp",
  "ipiOutros",
  "cbsIbs",
  "irpj",
  "adicionalIrpj",
  "csll",
] as const;
export type TributoDre = (typeof TRIBUTOS_DRE)[number];
export const ENTRADAS_DRE = [
  "receitaBruta",
  "descontos",
  "devolucoes",
  "cmv",
  "taxasCartao",
  "fretes",
  "comissoes",
  "bonificacoes",
  "inadimplencia",
  "outrasVariaveis",
  "brindes",
  "captacaoLeads",
  "salarios",
  "consultorias",
  "sistemas",
  "rateios",
  "outrasFixas",
  "antecipacao",
  "depreciacao",
  "receitasFinanceiras",
] as const;
export type EntradaDre = (typeof ENTRADAS_DRE)[number];
export const METAS_PERCENTUAIS_DRE = ENTRADAS_DRE.filter(
  (k) => !["receitaBruta", "cmv"].includes(k),
);
const entrada = z.enum(ENTRADAS_DRE);
export const ladoDreSchema = z
  .object({
    valores: z.partialRecord(entrada, money.nullable()).default({}),
    clientes: z.number().int().min(0).max(1_000_000_000).nullable().default(null),
    // These are fractions, never prefilled from the workbook's private targets/rates.
    metasPercentuais: z.partialRecord(entrada, decimal.nullable()).default({}),
    margemAntesDeducoes: decimal
      .nullable()
      .default(null)
      .refine(
        (v) => v === null || (decimal.safeParse(v).success && dec(v) <= SCALE),
        "A margem antes das deduções deve estar entre 0% e 100%",
      ),
    tributos: z
      .partialRecord(
        z.enum(TRIBUTOS_DRE),
        z
          .object({
            taxa: decimal.nullable(),
            apurado: money.nullable(),
          })
          .strict(),
      )
      .default({}),
  })
  .strict();
export type LadoDre = z.infer<typeof ladoDreSchema>;
export const documentoDreSchema = z
  .object({
    modelo: z.literal(1),
    competencia: competenciaDreSchema,
    orcado: ladoDreSchema,
    realizado: ladoDreSchema,
  })
  .strict();
export type DocumentoDre = z.infer<typeof documentoDreSchema>;

/** Keep saved-version metadata with every calculated historical competence. */
export function montarHistoricoDre(
  registros: readonly {
    documento: DocumentoDre;
    estado: "rascunho" | "validado";
    versao: number;
  }[],
) {
  return registros.map(({ documento, estado, versao }) => ({
    ...calcularDre(documento),
    estado,
    versao,
  }));
}
export type CompetenciaHistoricoDre = ReturnType<typeof montarHistoricoDre>[number];

type Unidade = "dinheiro" | "percentual" | "quantidade";
type ChaveCalculada =
  | "receitaLiquida"
  | "lucroBruto"
  | "margemBruta"
  | "contribuicao"
  | "margemContribuicao"
  | "ebitda"
  | "margemEbitda"
  | "ebit"
  | "antesIrCsll"
  | "resultadoLiquido"
  | "margemLiquida"
  | "cargaTributaria"
  | "taxaTributaria"
  | "clientes";
export type ChaveDre = EntradaDre | TributoDre | ChaveCalculada;
export const LINHAS_DRE: readonly {
  chave: ChaveDre;
  rotulo: string;
  unidade: Unidade;
  total?: boolean;
}[] = [
  {
    chave: "receitaBruta",
    rotulo: "Receita bruta / faturamento",
    unidade: "dinheiro",
    total: true,
  },
  { chave: "descontos", rotulo: "Descontos comerciais e Pix", unidade: "dinheiro" },
  { chave: "devolucoes", rotulo: "Devoluções e cancelamentos", unidade: "dinheiro" },
  { chave: "icms", rotulo: "ICMS próprio líquido", unidade: "dinheiro" },
  { chave: "pis", rotulo: "PIS", unidade: "dinheiro" },
  { chave: "cofins", rotulo: "COFINS", unidade: "dinheiro" },
  {
    chave: "stDifalFcp",
    rotulo: "ICMS-ST / DIFAL / FCP (quando custo da venda)",
    unidade: "dinheiro",
  },
  { chave: "ipiOutros", rotulo: "IPI e outros tributos sobre vendas", unidade: "dinheiro" },
  { chave: "cbsIbs", rotulo: "CBS / IBS líquidos (quando aplicáveis)", unidade: "dinheiro" },
  { chave: "receitaLiquida", rotulo: "Receita líquida", unidade: "dinheiro", total: true },
  { chave: "cmv", rotulo: "CMV", unidade: "dinheiro" },
  { chave: "taxasCartao", rotulo: "Taxas de cartão de crédito", unidade: "dinheiro" },
  { chave: "lucroBruto", rotulo: "Lucro bruto", unidade: "dinheiro", total: true },
  { chave: "margemBruta", rotulo: "Margem bruta", unidade: "percentual" },
  { chave: "fretes", rotulo: "Fretes e logística variável", unidade: "dinheiro" },
  { chave: "comissoes", rotulo: "Comissões e encargos variáveis", unidade: "dinheiro" },
  { chave: "bonificacoes", rotulo: "Bonificações a custo", unidade: "dinheiro" },
  { chave: "inadimplencia", rotulo: "Provisão inadimplência operacional", unidade: "dinheiro" },
  { chave: "outrasVariaveis", rotulo: "Outras despesas variáveis", unidade: "dinheiro" },
  {
    chave: "contribuicao",
    rotulo: "Margem de contribuição (R$)",
    unidade: "dinheiro",
    total: true,
  },
  { chave: "margemContribuicao", rotulo: "Margem de contribuição (%)", unidade: "percentual" },
  { chave: "brindes", rotulo: "Investimento em brindes", unidade: "dinheiro" },
  { chave: "captacaoLeads", rotulo: "Investimento para captação de leads", unidade: "dinheiro" },
  { chave: "salarios", rotulo: "Salários e encargos fixos", unidade: "dinheiro" },
  { chave: "consultorias", rotulo: "Consultorias e serviços", unidade: "dinheiro" },
  { chave: "sistemas", rotulo: "CRM, sistemas e ferramentas", unidade: "dinheiro" },
  { chave: "rateios", rotulo: "Rateios administrativos e operacionais", unidade: "dinheiro" },
  { chave: "outrasFixas", rotulo: "Outras despesas fixas", unidade: "dinheiro" },
  { chave: "antecipacao", rotulo: "Antecipação de recebíveis (taxas)", unidade: "dinheiro" },
  { chave: "ebitda", rotulo: "EBITDA gerencial ajustado", unidade: "dinheiro", total: true },
  { chave: "margemEbitda", rotulo: "Margem EBITDA gerencial ajustado", unidade: "percentual" },
  { chave: "depreciacao", rotulo: "Depreciação e amortização", unidade: "dinheiro" },
  { chave: "ebit", rotulo: "EBIT / resultado operacional", unidade: "dinheiro", total: true },
  { chave: "receitasFinanceiras", rotulo: "Receitas financeiras", unidade: "dinheiro" },
  {
    chave: "antesIrCsll",
    rotulo: "Resultado antes de IRPJ e CSLL",
    unidade: "dinheiro",
    total: true,
  },
  { chave: "irpj", rotulo: "IRPJ — provisão mensal", unidade: "dinheiro" },
  { chave: "adicionalIrpj", rotulo: "Adicional de IRPJ — provisão mensal", unidade: "dinheiro" },
  { chave: "csll", rotulo: "CSLL — provisão mensal", unidade: "dinheiro" },
  {
    chave: "resultadoLiquido",
    rotulo: "Resultado líquido gerencial",
    unidade: "dinheiro",
    total: true,
  },
  { chave: "margemLiquida", rotulo: "Margem líquida", unidade: "percentual" },
  { chave: "cargaTributaria", rotulo: "Carga tributária total", unidade: "dinheiro", total: true },
  { chave: "taxaTributaria", rotulo: "Carga tributária efetiva", unidade: "percentual" },
  { chave: "clientes", rotulo: "Clientes únicos faturados", unidade: "quantidade" },
];
export const RESUMO_DRE: readonly ChaveDre[] = [
  "receitaBruta",
  "clientes",
  "margemBruta",
  "contribuicao",
  "margemContribuicao",
  "ebitda",
  "margemEbitda",
  "cargaTributaria",
  "taxaTributaria",
  "resultadoLiquido",
  "margemLiquida",
];

type Decimal = bigint | null;
const valor = (v: string | null | undefined): Decimal => (v == null ? null : dec(v));
const multiplicar = (a: Decimal, b: Decimal): Decimal =>
  a === null || b === null ? null : (a * b) / SCALE;
const razao = (a: Decimal, b: Decimal): Decimal =>
  a === null || b === null || b === 0n ? null : (a * SCALE) / b;
const diferenca = (a: Decimal, b: Decimal): Decimal => (a === null || b === null ? null : a - b);
const somar = (...v: Decimal[]): Decimal =>
  v.some((x) => x === null) ? null : v.reduce<bigint>((s, x) => s + x!, 0n);
const json = (v: Decimal) => (v === null ? null : str(v));

function calcularLado(d: LadoDre, modo: "orcado" | "realizado") {
  const v = {} as Record<ChaveDre, Decimal>;
  v.receitaBruta = valor(d.valores.receitaBruta);
  for (const k of ENTRADAS_DRE) {
    if (k === "receitaBruta") continue;
    const margem = valor(d.margemAntesDeducoes);
    v[k] =
      modo === "realizado"
        ? valor(d.valores[k])
        : multiplicar(
            v.receitaBruta,
            k === "cmv" ? (margem === null ? null : SCALE - margem) : valor(d.metasPercentuais[k]),
          );
  }
  const origemTributos = {} as Record<TributoDre, "apurado" | "estimado" | "pendente">;
  for (const k of TRIBUTOS_DRE) {
    const t = d.tributos[k];
    v[k] =
      v.receitaBruta === null
        ? null
        : (valor(t?.apurado) ?? multiplicar(v.receitaBruta, valor(t?.taxa)));
    origemTributos[k] = v[k] === null ? "pendente" : t?.apurado != null ? "apurado" : "estimado";
  }
  v.receitaLiquida = diferenca(
    v.receitaBruta,
    somar(v.descontos, v.devolucoes, v.icms, v.pis, v.cofins, v.stDifalFcp, v.ipiOutros, v.cbsIbs),
  );
  v.lucroBruto = diferenca(v.receitaLiquida, somar(v.cmv, v.taxasCartao));
  v.contribuicao = diferenca(
    v.lucroBruto,
    somar(v.fretes, v.comissoes, v.bonificacoes, v.inadimplencia, v.outrasVariaveis),
  );
  v.ebitda = diferenca(
    v.contribuicao,
    somar(
      v.brindes,
      v.captacaoLeads,
      v.salarios,
      v.consultorias,
      v.sistemas,
      v.rateios,
      v.outrasFixas,
      v.antecipacao,
    ),
  );
  v.ebit = diferenca(v.ebitda, v.depreciacao);
  v.antesIrCsll = somar(v.ebit, v.receitasFinanceiras);
  v.resultadoLiquido = diferenca(v.antesIrCsll, somar(v.irpj, v.adicionalIrpj, v.csll));
  v.cargaTributaria = somar(...TRIBUTOS_DRE.map((k) => v[k]));
  v.clientes = d.clientes === null ? null : dec(String(d.clientes));
  v.margemBruta = razao(v.lucroBruto, v.receitaBruta);
  v.margemContribuicao = razao(v.contribuicao, v.receitaBruta);
  v.margemEbitda = razao(v.ebitda, v.receitaBruta);
  v.margemLiquida = razao(v.resultadoLiquido, v.receitaBruta);
  v.taxaTributaria = razao(v.cargaTributaria, v.receitaBruta);
  return {
    v,
    origemTributos,
    pendencias: LINHAS_DRE.filter((l) => v[l.chave] === null).map((l) => l.chave),
  };
}

/** No missing expense/tax is silently treated as zero, even when Excel SUM would do so. */
export function calcularDre(bruto: unknown) {
  const d = documentoDreSchema.parse(bruto);
  const meta = calcularLado(d.orcado, "orcado"),
    real = calcularLado(d.realizado, "realizado");
  return {
    competencia: d.competencia,
    pendencias: { orcado: meta.pendencias, realizado: real.pendencias },
    origemTributos: { orcado: meta.origemTributos, realizado: real.origemTributos },
    linhas: LINHAS_DRE.map((l) => {
      const m = meta.v[l.chave],
        r = real.v[l.chave];
      const verticalMeta = l.unidade === "dinheiro" ? razao(m, meta.v.receitaBruta) : null;
      const verticalReal = l.unidade === "dinheiro" ? razao(r, real.v.receitaBruta) : null;
      return {
        ...l,
        orcado: json(m),
        realizado: json(r),
        cobertura: json(razao(r, m)),
        desvio: json(
          l.unidade === "percentual" ? multiplicar(diferenca(r, m), dec("100")) : diferenca(r, m),
        ),
        verticalMeta: json(verticalMeta),
        verticalReal: json(verticalReal),
        desvioPp: json(multiplicar(diferenca(verticalReal, verticalMeta), dec("100"))),
      };
    }),
  };
}
export type DreCalculada = ReturnType<typeof calcularDre>;

export function documentoDreVazio(competencia: string): DocumentoDre {
  return documentoDreSchema.parse({ modelo: 1, competencia, orcado: {}, realizado: {} });
}

/** Display rounding only, half away from zero; calculations retain 12 fractional digits. */
export function formatarDecimalDre(v: string | null, casas = 2): string {
  if (v === null) return "—";
  if (!Number.isInteger(casas) || casas < 0 || casas > 12) throw Error("Precisão inválida");
  const n = dec(v),
    abs = n < 0n ? -n : n;
  const fator = 10n ** BigInt(12 - casas),
    arredondado = (abs + fator / 2n) / fator;
  const unidade = 10n ** BigInt(casas);
  const sinal = n < 0n && arredondado !== 0n ? "−" : "";
  const inteiro = (arredondado / unidade).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (
    sinal + inteiro + (casas ? "," + (arredondado % unidade).toString().padStart(casas, "0") : "")
  );
}
