import type { DiaSite } from "./mimo-dashboard-canais";
import type { CampoMeta, MetasIndicadores, TipoCampoMeta } from "./mimo-metas-indicadores";

/**
 * Acompanhamento diário do Site no formato da planilha modelo do dono (dez/2026). Realizado e pedidos vêm
 * da loja; o orçado é a meta de faturamento do mês dividida pelos dias; investimento, cliques, visitas,
 * carrinho e checkouts são lançados à mão por dia (chaves com data nas metas) enquanto não há integração.
 * Cálculo puro. Dinheiro em centavos.
 */
export const CAMPOS_METAS_SITE: CampoMeta[] = [
  {
    chave: "site_faturamento_mes",
    rotulo: "Faturamento do site no mês",
    tipo: "moeda",
    ajuda: "Dividido igualmente por todos os dias do mês.",
  },
];

export const LANCAMENTOS_SITE = [
  { campo: "investimento", chave: "site_investimento", rotulo: "Investimento", tipo: "moeda" },
  { campo: "cliques", chave: "site_cliques", rotulo: "Cliques no link", tipo: "inteiro" },
  { campo: "visitas", chave: "site_visitas", rotulo: "Visitas", tipo: "inteiro" },
  { campo: "carrinho", chave: "site_carrinho", rotulo: "Adição ao carrinho", tipo: "inteiro" },
  { campo: "checkouts", chave: "site_checkouts", rotulo: "Checkouts iniciados", tipo: "inteiro" },
] as const satisfies readonly { campo: string; chave: string; rotulo: string; tipo: TipoCampoMeta }[];
type CampoLancado = (typeof LANCAMENTOS_SITE)[number]["campo"];
/** Chave do lançamento de um dia na tabela de metas, por exemplo `site_visitas:2031-03-05`. */
export const chaveLancamentoSite = (chave: string, dia: string) => `${chave}:${dia}`;

/** Meta do mês dividida igualmente pelos dias, em centavos inteiros: a soma dos dias é a própria meta. */
export function orcadoPorDia(metaMes: number, dias: number) {
  const total = Math.round(metaMes);
  return Array.from(
    { length: dias },
    (_, i) => Math.floor((total * (i + 1)) / dias) - Math.floor((total * i) / dias),
  );
}

/** O que se sabe de um dia; `null` é "sem meta" (orçado) ou "não lançado" (campos manuais). */
type BaseSite = Record<CampoLancado, number | null> & {
  orcado: number | null;
  realizado: number;
  pedidos: number;
};
export type LinhaSite = BaseSite & {
  /** Realizado ÷ orçado. */
  cobertura: number | null;
  /** Realizado − orçado. */
  delta: number | null;
  /** Pedidos ÷ visitas. */
  txConversao: number | null;
  /** Pedidos ÷ checkouts iniciados. */
  txCheckout: number | null;
  /** Adições ao carrinho ÷ visitas. */
  txCarrinho: number | null;
  /** Investimento ÷ pedidos. */
  cpa: number | null;
  /** Realizado ÷ pedidos. */
  ticket: number | null;
  /** (Realizado − investimento) ÷ investimento. */
  roi: number | null;
  /** Realizado ÷ investimento. */
  roas: number | null;
};
export type DiaLinhaSite = LinhaSite & { data: string };

type Parte = (d: BaseSite) => number | null;

/** Linha de um dia (lista com um item) ou de total: soma só o que existe e recalcula as razões das somas. */
function totalizar(dias: BaseSite[]): LinhaSite {
  const soma = (parte: Parte) => {
    const valores = dias.map(parte).filter((v): v is number => v !== null);
    return valores.length ? valores.reduce((s, v) => s + v, 0) : null;
  };
  // Só entram os dias em que as duas partes existem: faturamento de dia sem investimento lançado, por
  // exemplo, inflaria o ROAS do total.
  const razao = (numerador: Parte, denominador: Parte) => {
    let n = 0;
    let d = 0;
    for (const dia of dias) {
      const a = numerador(dia);
      const b = denominador(dia);
      if (a === null || b === null) continue;
      n += a;
      d += b;
    }
    return d > 0 ? n / d : null;
  };
  const orcado = soma((d) => d.orcado);
  const realizado = soma((d) => d.realizado) ?? 0;
  return {
    orcado,
    realizado,
    pedidos: soma((d) => d.pedidos) ?? 0,
    investimento: soma((d) => d.investimento),
    cliques: soma((d) => d.cliques),
    visitas: soma((d) => d.visitas),
    carrinho: soma((d) => d.carrinho),
    checkouts: soma((d) => d.checkouts),
    cobertura: orcado ? realizado / orcado : null,
    delta: orcado === null ? null : realizado - orcado,
    txConversao: razao((d) => d.pedidos, (d) => d.visitas),
    txCheckout: razao((d) => d.pedidos, (d) => d.checkouts),
    txCarrinho: razao((d) => d.carrinho, (d) => d.visitas),
    cpa: razao((d) => d.investimento, (d) => d.pedidos),
    ticket: razao((d) => d.realizado, (d) => d.pedidos),
    roi: razao((d) => (d.investimento === null ? null : d.realizado - d.investimento), (d) => d.investimento),
    roas: razao((d) => d.realizado, (d) => d.investimento),
  };
}

/**
 * Tabela do mês "AAAA-MM": todos os dias do calendário, com totais por semana (domingo a sábado) e do mês.
 * `vendas` são os dias do `resumoSite` (dia sem venda ou ainda por vir conta zero).
 */
export function montarAcompanhamentoSite(mes: string, vendas: DiaSite[], metas: MetasIndicadores) {
  const [ano, m] = mes.split("-").map(Number);
  const totalDias = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  const meta = metas.site_faturamento_mes;
  const orcados = typeof meta === "number" ? orcadoPorDia(meta, totalDias) : null;
  const porDia = new Map(vendas.map((v) => [v.dia, v]));
  const linhas: DiaLinhaSite[] = Array.from({ length: totalDias }, (_, i) => {
    const data = `${mes}-${String(i + 1).padStart(2, "0")}`;
    const lancado = (chave: string) => {
      const v = metas[chaveLancamentoSite(chave, data)];
      return typeof v === "number" ? v : null;
    };
    const base = {
      orcado: orcados ? orcados[i] : null,
      realizado: porDia.get(data)?.valor ?? 0,
      pedidos: porDia.get(data)?.pedidos ?? 0,
      ...Object.fromEntries(LANCAMENTOS_SITE.map((c) => [c.campo, lancado(c.chave)])),
    } as BaseSite;
    return { data, ...totalizar([base]) };
  });
  const semanas: DiaLinhaSite[][] = [];
  for (const linha of linhas) {
    // Como em Tele Vendas: fim de semana solto no começo do mês entra na primeira semana com dia útil.
    const diaDe = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
    const temUtil = semanas.at(-1)?.some((d) => diaDe(d.data) !== 0 && diaDe(d.data) !== 6);
    if (!semanas.length || (diaDe(linha.data) === 0 && temUtil)) semanas.push([]);
    semanas[semanas.length - 1].push(linha);
  }
  return {
    semanas: semanas.map((dias, i) => ({ numero: i + 1, dias, total: totalizar(dias) })),
    total: totalizar(linhas),
  };
}
export type AcompanhamentoSite = ReturnType<typeof montarAcompanhamentoSite>;
