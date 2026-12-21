import type { CampoMeta, MetasIndicadores } from "./mimo-metas-indicadores";
import { limitesMes } from "./mimo-periodo";
import {
  contarDias,
  DIAS_HISTORICO,
  statusDoAtingimento,
  type Intervalo,
  type PeriodoFunil,
} from "./mimo-sales-performance";

/**
 * Painel "Performance Meta Ads - Televendas" no formato da planilha modelo do dono (dez/2026): Meta,
 * Realizado e atingimento no funil (formato do Tele-venda desde 21/12/2026) e uma linha por campanha com TOTAL. Cálculo puro. Dinheiro em
 * centavos; `null` é dado indisponível e nunca vira zero.
 */
const BASE = [
  "alcance",
  "impressoes",
  "faturamento",
  "investimento",
  "capturados",
  "qualificados",
  "convertidos",
] as const;
type Base = (typeof BASE)[number];
export type BaseAds = Record<Base, number | null>;
export type CampanhaAds = BaseAds & { identidade: string; campanha: string };
export type LinhaAds = BaseAds & {
  /** Investimento ÷ capturados. */
  cpl: number | null;
  /** Investimento ÷ qualificados. */
  cpql: number | null;
  /** Faturamento ÷ investimento. */
  roas: number | null;
  /** (Faturamento − investimento) ÷ investimento. */
  roi: number | null;
  /** Capturados ÷ alcance. */
  txCapturado: number | null;
  /** Qualificados ÷ capturados. */
  txQualificado: number | null;
  /** Convertidos ÷ capturados. */
  txConvertido: number | null;
};
export type ColunaAds = keyof LinhaAds;

/** Metas do mês digitadas pela gestão; as das colunas derivadas (CPL, ROAS, taxas…) saem destas. */
export const CAMPOS_METAS_ADS: CampoMeta[] = [
  { chave: "ads_alcance", rotulo: "Alcance", tipo: "inteiro" },
  { chave: "ads_impressoes", rotulo: "Impressões", tipo: "inteiro" },
  { chave: "ads_faturamento", rotulo: "Faturamento", tipo: "moeda" },
  { chave: "ads_investimento", rotulo: "Investimento", tipo: "moeda" },
  { chave: "ads_capturados", rotulo: "Leads capturados", tipo: "inteiro" },
  { chave: "ads_qualificados", rotulo: "Leads qualificados", tipo: "inteiro" },
  { chave: "ads_convertidos", rotulo: "Leads convertidos", tipo: "inteiro" },
];

const dividir = (n: number | null, d: number | null) => (n === null || d === null || d <= 0 ? null : n / d);

/** Razões de uma linha, sempre recalculadas das colunas base. Divisão por zero fica sem valor. */
export function derivarAds(b: BaseAds): LinhaAds {
  return {
    ...b,
    cpl: dividir(b.investimento, b.capturados),
    cpql: dividir(b.investimento, b.qualificados),
    roas: dividir(b.faturamento, b.investimento),
    roi:
      b.faturamento === null || b.investimento === null
        ? null
        : dividir(b.faturamento - b.investimento, b.investimento),
    txCapturado: dividir(b.capturados, b.alcance),
    txQualificado: dividir(b.qualificados, b.capturados),
    txConvertido: dividir(b.convertidos, b.capturados),
  };
}

/**
 * Período do painel: do dia 1 até ontem (D-1) no mês atual e o mês inteiro nos meses fechados.
 * `null` quando o mês ainda não tem dia fechado (dia 1 ou mês futuro).
 */
export function periodoAds(competencia: string, hoje: string) {
  const { inicio, fim } = limitesMes(competencia);
  if (fim < hoje) return { inicio, fim, fechado: true };
  const ontem = new Date(Date.parse(hoje) - 86400000).toISOString().slice(0, 10);
  return ontem < inicio ? null : { inicio, fim: ontem, fechado: false };
}
export type PeriodoAds = ReturnType<typeof periodoAds>;

/**
 * Linhas por campanha, TOTAL, Meta e Cobertura% (realizado ÷ meta). O total de uma coluna só existe quando
 * todas as campanhas têm o dado: soma parcial passaria por total. As razões do total e da meta são
 * recalculadas das colunas base, nunca somadas.
 */
export function montarPerformanceAds(campanhas: CampanhaAds[], metas: MetasIndicadores, fracao = 1) {
  const base = (valor: (coluna: Base) => number | null) =>
    derivarAds(Object.fromEntries(BASE.map((c) => [c, valor(c)])) as BaseAds);
  const total = base((c) =>
    campanhas.length && campanhas.every((l) => l[c] !== null)
      ? campanhas.reduce((s, l) => s + l[c]!, 0)
      : null,
  );
  // A meta é do mês: num período menor vale a parte proporcional (as razões não mudam).
  const meta = base((c) => (typeof metas[`ads_${c}`] === "number" ? metas[`ads_${c}`] * fracao : null));
  const cobertura = Object.fromEntries(
    (Object.keys(total) as ColunaAds[]).map((c) => [c, dividir(total[c], meta[c])]),
  ) as LinhaAds;
  return {
    campanhas: campanhas.map((c) => ({ identidade: c.identidade, campanha: c.campanha, ...derivarAds(c) })),
    total,
    meta,
    cobertura,
    /** Campanhas sem algum dado do Meta ou do CRM (importação sem IDs, linhas sobrepostas ou campo vazio). */
    incompletas: campanhas.filter((l) =>
      (["alcance", "impressoes", "investimento", "capturados", "qualificados"] as const).some(
        (c) => l[c] === null,
      ),
    ).length,
  };
}
export type PerformanceAds = ReturnType<typeof montarPerformanceAds>;

/** Atalhos de período do funil: os do Tele-venda menos "Hoje", porque o Meta Ads é D-1. */
export const ATALHOS_ADS = ["ontem", "semana", "mes"] as const satisfies readonly PeriodoFunil[];
export type AtalhoAds = (typeof ATALHOS_ADS)[number];

/** Parte da meta do mês que cabe no período: dias do período ÷ dias do mês em que ele termina. */
export function fracaoDoMes(periodo: Intervalo) {
  const mes = limitesMes(`${periodo.fim.slice(0, 7)}-01`);
  return Math.min(1, contarDias(periodo).corridos / contarDias(mes).corridos);
}

/**
 * Multiplicador que projeta o mês pelo ritmo do período (1 ÷ fração decorrida). Só existe no mês em
 * andamento contado desde o dia 1: em 7 dias soltos ou num mês fechado não há o que projetar.
 */
export function fatorProjecao(periodo: PeriodoAds) {
  if (!periodo || periodo.fechado || !periodo.inicio.endsWith("-01")) return null;
  const fracao = fracaoDoMes(periodo);
  return fracao < 1 ? 1 / fracao : null;
}

// Gastar mais ou menos que o orçado e custo por lead (quanto menor, melhor) não se leem como "bateu a meta".
const NEUTRAS: ColunaAds[] = ["investimento", "cpl", "cpql"];
/** Régua do Tele-venda (OK, atenção, crítico) sobre realizado ÷ meta; sem status nas colunas neutras. */
export const statusAds = (coluna: ColunaAds, atingimento: number | null) =>
  NEUTRAS.includes(coluna) ? null : statusDoAtingimento(atingimento);

const FUNIL: { chave: Base; rotulo: string }[] = [
  { chave: "alcance", rotulo: "Alcance" },
  { chave: "impressoes", rotulo: "Impressões" },
  { chave: "capturados", rotulo: "Leads capturados" },
  { chave: "qualificados", rotulo: "Leads qualificados" },
  { chave: "convertidos", rotulo: "Leads convertidos" },
];
/** Linhas do funil no formato do Tele-venda. `historico` é o total dos 60 dias antes do período. */
export function linhasFunilAds(p: PerformanceAds, historico: BaseAds | null, periodo: Intervalo | null) {
  const dias = periodo ? contarDias(periodo).corridos : 0;
  return FUNIL.map((i) => {
    const realizado = p.total[i.chave];
    const antes = historico?.[i.chave] ?? null;
    return {
      ...i,
      historicoDia: antes === null ? null : antes / DIAS_HISTORICO,
      metaPeriodo: p.meta[i.chave],
      realizado,
      realizadoDia: realizado === null || dias < 2 ? null : realizado / dias,
      atingimento: p.cobertura[i.chave],
      status: statusAds(i.chave, p.cobertura[i.chave]),
    };
  });
}
export type LinhaFunilAds = ReturnType<typeof linhasFunilAds>[number];
