import type { MetasIndicadores } from "./mimo-metas-indicadores";

/**
 * Indicadores diários de Tele Vendas no formato das planilhas modelo do dono (dez/2026): faturamento,
 * investimento, clientes e ticket médio; e o acompanhamento de leads (capturado, qualificado, convertido).
 * Cálculo puro. Dinheiro em centavos.
 */
export type DiaIndicadores = {
  data: string;
  /** Dia útil do mês nas Vendas diárias (segunda a sexta, fora feriado). */
  util: boolean;
  faturamentoOrcado: number;
  faturamentoRealizado: number;
  investimento: number;
  clientes: number;
  capturados: number;
  qualificados: number;
  convertidos: number;
};

export type Par = { orcado: number | null; realizado: number; cobertura: number | null; delta: number | null };
const par = (orcado: number | null, realizado: number): Par => ({
  orcado,
  realizado,
  cobertura: orcado ? realizado / orcado : null,
  delta: orcado === null ? null : realizado - orcado,
});
const taxa = (n: number, d: number) => (d > 0 ? n / d : null);

export type LinhaIndicadores = {
  faturamento: Par;
  investimento: Par;
  clientes: Par;
  /** Faturamento realizado ÷ clientes realizados. */
  ticket: number | null;
  capturados: Par;
  qualificados: Par;
  convertidos: Par;
  /** Convertido ÷ capturado. */
  txConversao: number | null;
  /** Qualificado ÷ capturado. */
  txQualificacao: number | null;
  /** Convertido ÷ qualificado. */
  txFechamento: number | null;
};
export type DiaLinha = LinhaIndicadores & { data: string; util: boolean };

const CHAVES = ["faturamento", "investimento", "clientes", "capturados", "qualificados", "convertidos"] as const;

function somar(linhas: LinhaIndicadores[]): LinhaIndicadores {
  const soma = (chave: (typeof CHAVES)[number]) => {
    const comMeta = linhas.filter((l) => l[chave].orcado !== null);
    return par(
      comMeta.length ? comMeta.reduce((s, l) => s + (l[chave].orcado ?? 0), 0) : null,
      linhas.reduce((s, l) => s + l[chave].realizado, 0),
    );
  };
  const t = Object.fromEntries(CHAVES.map((c) => [c, soma(c)])) as Record<(typeof CHAVES)[number], Par>;
  return {
    ...t,
    ticket: taxa(t.faturamento.realizado, t.clientes.realizado),
    txConversao: taxa(t.convertidos.realizado, t.capturados.realizado),
    txQualificacao: taxa(t.qualificados.realizado, t.capturados.realizado),
    txFechamento: taxa(t.convertidos.realizado, t.qualificados.realizado),
  };
}

const diaDaSemana = (data: string) => new Date(`${data}T00:00:00Z`).getUTCDay();

/**
 * Tabela do mês com um dia por linha e totais por semana (domingo a sábado, como na planilha). Um fim de
 * semana solto no começo do mês entra na primeira semana com dia útil. Metas por dia: investimento e leads
 * valem para todos os dias; clientes, só para os dias úteis; o faturamento vem das Vendas diárias.
 * `temFaturamento` falso (mês sem Vendas diárias) deixa o orçado do faturamento sem valor.
 */
export function montarIndicadores(dias: DiaIndicadores[], metas: MetasIndicadores, temFaturamento = true) {
  const meta = (chave: string) => (typeof metas[chave] === "number" ? metas[chave] : null);
  const linhas: DiaLinha[] = [...dias]
    .sort((a, b) => a.data.localeCompare(b.data))
    .map((d) => {
      const clientesDia = meta("tv_clientes_dia");
      return {
        data: d.data,
        util: d.util,
        ...somar([
          {
            faturamento: par(temFaturamento ? d.faturamentoOrcado : null, d.faturamentoRealizado),
            investimento: par(meta("tv_investimento_dia"), d.investimento),
            clientes: par(clientesDia === null ? null : d.util ? clientesDia : 0, d.clientes),
            capturados: par(meta("tv_capturados_dia"), d.capturados),
            qualificados: par(meta("tv_qualificados_dia"), d.qualificados),
            convertidos: par(meta("tv_convertidos_dia"), d.convertidos),
            ticket: null,
            txConversao: null,
            txQualificacao: null,
            txFechamento: null,
          },
        ]),
      };
    });
  const semanas: { numero: number; dias: DiaLinha[]; total: LinhaIndicadores }[] = [];
  let atual: DiaLinha[] = [];
  const fechar = () => {
    if (atual.length) semanas.push({ numero: semanas.length + 1, dias: atual, total: somar(atual) });
    atual = [];
  };
  for (const linha of linhas) {
    const temUtil = atual.some((d) => { const s = diaDaSemana(d.data); return s !== 0 && s !== 6; });
    if (diaDaSemana(linha.data) === 0 && temUtil) fechar();
    atual.push(linha);
  }
  fechar();
  return { semanas, total: somar(linhas) };
}
export type IndicadoresMes = ReturnType<typeof montarIndicadores>;

/** Competências (AAAA-MM-01) de um ano, de janeiro a dezembro. */
export const competenciasDoAno = (ano: number) =>
  Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, "0")}-01`);

/** Dias do mês (AAAA-MM-DD) de uma competência. */
export function diasDaCompetencia(competencia: string) {
  const [ano, mes] = competencia.split("-").map(Number);
  const total = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return Array.from({ length: total }, (_, i) => `${competencia.slice(0, 8)}${String(i + 1).padStart(2, "0")}`);
}

/**
 * Leva contagens por data às datas que têm linha (dias úteis das Vendas diárias): a contagem de um dia
 * sem linha vai para a próxima data com linha (ou a última), como o faturamento das Vendas diárias faz.
 */
export function levarParaLinhas(datasComLinha: string[], contagem: Record<string, number>, prefixoMes: string) {
  const destino = new Map<string, number>();
  const ordenadas = [...datasComLinha].sort();
  for (const [data, n] of Object.entries(contagem)) {
    if (!data.startsWith(prefixoMes) || !n) continue;
    const alvo = ordenadas.find((d) => d >= data) ?? ordenadas[ordenadas.length - 1] ?? data;
    destino.set(alvo, (destino.get(alvo) ?? 0) + n);
  }
  return destino;
}

/** Investimento (centavos) e leads de uma linha da tabela diária de vendas. */
export type FunilDia = Pick<DiaIndicadores, "investimento" | "capturados" | "qualificados" | "convertidos">;
export const SEM_FUNIL: FunilDia = { investimento: 0, capturados: 0, qualificados: 0, convertidos: 0 };
export const somarFunil = (linhas: FunilDia[]): FunilDia =>
  linhas.reduce(
    (s, l) => ({
      investimento: s.investimento + l.investimento,
      capturados: s.capturados + l.capturados,
      qualificados: s.qualificados + l.qualificados,
      convertidos: s.convertidos + l.convertidos,
    }),
    SEM_FUNIL,
  );

/** Como `levarParaLinhas`, para o funil: o que caiu num dia sem linha vai para a próxima linha (ou a última). */
export function levarDiasParaLinhas(datasComLinha: string[], dias: DiaIndicadores[]) {
  const ordenadas = [...datasComLinha].sort();
  const destino = new Map<string, FunilDia>();
  for (const d of dias) {
    const alvo = ordenadas.find((l) => l >= d.data) ?? ordenadas[ordenadas.length - 1];
    if (alvo) destino.set(alvo, somarFunil([destino.get(alvo) ?? SEM_FUNIL, d]));
  }
  return destino;
}
