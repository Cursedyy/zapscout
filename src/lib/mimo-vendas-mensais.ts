import { z } from "zod";

export const centavosVenda = z.number().int().min(0).max(999_999_999_999);
export const edicaoVendasSchema = z.object({
  competencia: z.iso.date(), dia: z.iso.date().nullable(), esperado: centavosVenda, valor: centavosVenda,
});
export type EdicaoVendas = z.infer<typeof edicaoVendasSchema>;
const diaImportado = z.object({ data: z.iso.date(), feriado: z.boolean(), realizado: centavosVenda });
const registroSchema = z.object({
  competencia: z.iso.date(),
  demonstrativo: z.object({
    semanas: z.array(z.object({ numero: z.number().int().min(1).max(6), dias: z.array(diaImportado).min(1).max(7) })).min(1).max(6),
    total: z.object({ orcado: centavosVenda }),
  }),
  ajustes: z.record(z.string(), centavosVenda).default({}),
});

export function valorEmCentavos(entrada: string): number | null {
  const s = entrada.trim();
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(s) && !/^\d+\.\d{1,2}$/.test(s)) return null;
  const decimal = s.includes(",") ? s.replace(/\./g, "").replace(",", ".")
    : /^\d+\.\d{1,2}$/.test(s) ? s : s.replace(/\./g, "");
  const [inteiro, fracao = ""] = decimal.split(".");
  const valor = Number(inteiro) * 100 + Number(fracao.padEnd(2, "0"));
  return centavosVenda.safeParse(valor).success ? valor : null;
}

function totais(orcado: number, realizado: number) {
  // Both inputs are integer cents. Round the percentage only for display.
  const coberturaBps = orcado > 0 ? Math.round((realizado / orcado) * 10000) : null;
  return { orcado, realizado, coberturaBps, diferenca: realizado - orcado };
}
export type TotaisVendas = ReturnType<typeof totais>;

/**
 * Primeiro mês em que os pedidos do Tira-pedido entram sozinhos no realizado. Os meses
 * anteriores vieram da planilha, que já trazia essas vendas; somar de novo contaria em dobro.
 */
export const INICIO_PEDIDOS_NO_REALIZADO = "2026-12-01";
/** Pedidos que não contam como venda (mesma regra das vendas por vendedor). */
export const STATUS_FORA_DO_REALIZADO = ["rascunho", "cancelado"] as const;

/**
 * Leva os pedidos (centavos por data de criação, horário de Brasília) às linhas do mês.
 * Pedido de sábado, domingo ou de data sem linha vai para o próximo dia da tabela; depois
 * do último dia, fica no último. Datas de outros meses e meses antes do início ficam de fora.
 */
export function pedidosNasLinhas(competencia: string, datas: string[], pedidos: Record<string, number>) {
  const linhas = new Map<string, number>();
  if (competencia < INICIO_PEDIDOS_NO_REALIZADO || !datas.length) return linhas;
  const ordenadas = [...datas].sort();
  const prefixo = competencia.slice(0, 7);
  for (const [data, valor] of Object.entries(pedidos)) {
    if (!data.startsWith(prefixo) || !valor) continue;
    const destino = ordenadas.find((d) => d >= data) ?? ordenadas[ordenadas.length - 1];
    linhas.set(destino, (linhas.get(destino) ?? 0) + valor);
  }
  return linhas;
}

export function calcularVendasMensais(bruto: unknown, pedidosPorData: Record<string, number> = {}) {
  const { competencia, demonstrativo, ajustes } = registroSchema.parse(bruto);
  const meta = ajustes.meta ?? demonstrativo.total.orcado;
  const dias = demonstrativo.semanas.flatMap(s => s.dias);
  const datasUteis = dias.filter(d => {
    const dia = new Date(d.data + "T00:00:00Z").getUTCDay();
    return !d.feriado && dia !== 0 && dia !== 6;
  }).map(d => d.data).sort();
  const base = datasUteis.length ? Math.floor(meta / datasUteis.length) : 0;
  const resto = datasUteis.length ? meta % datasUteis.length : 0;
  const metasDiarias = new Map(datasUteis.map((data, i) => [data, base + (i < resto ? 1 : 0)]));
  const doDia = pedidosNasLinhas(competencia, dias.map(d => d.data), pedidosPorData);
  const semanas = demonstrativo.semanas.map(semana => {
    const linhas = semana.dias.map(d => {
      // `manual` é o que a gestão lança fora do sistema (ou o importado); os pedidos somam por cima.
      const manual = ajustes[d.data] ?? d.realizado, pedidos = doDia.get(d.data) ?? 0;
      return { ...d, manual, pedidos, ...totais(metasDiarias.get(d.data) ?? 0, manual + pedidos) };
    });
    return { numero: semana.numero, dias: linhas, total: totais(
      linhas.reduce((s, d) => s + d.orcado, 0), linhas.reduce((s, d) => s + d.realizado, 0),
    ) };
  });
  return { competencia, semanas, diasUteis: datasUteis.length,
    total: totais(meta, semanas.reduce((s, semana) => s + semana.total.realizado, 0)) };
}
export type VendasMensais = ReturnType<typeof calcularVendasMensais>;

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
function pascoa(ano: number) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(ano, mes - 1, dia);
}

/** Feriados nacionais (Lei 662/1949 e Lei 14.759/2023) e a Sexta-feira Santa. */
export function feriadosNacionais(ano: number) {
  const fixos = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].map((d) => `${ano}-${d}`);
  const sextaSanta = new Date(pascoa(ano) - 2 * 86400000).toISOString().slice(0, 10);
  return new Set([...fixos, sextaSanta]);
}

/**
 * Demonstrativo de um mês novo no mesmo formato do importado da planilha:
 * semanas de segunda a sexta, feriados marcados e nada realizado ainda.
 * A meta parte da última meta em vigor; a gestão ajusta na própria tabela.
 */
export function montarDemonstrativoMes(competencia: string, metaCentavos: number) {
  const [ano, mes] = competencia.split("-").map(Number);
  const feriados = feriadosNacionais(ano);
  const semanas: { numero: number; dias: { data: string; feriado: boolean; realizado: number }[] }[] = [];
  let atual: (typeof semanas)[number] | null = null;
  for (let dia = 1; ; dia++) {
    const data = new Date(Date.UTC(ano, mes - 1, dia));
    if (data.getUTCMonth() !== mes - 1) break;
    const semana = data.getUTCDay();
    if (semana === 0 || semana === 6) { atual = null; continue; }
    if (!atual) { atual = { numero: semanas.length + 1, dias: [] }; semanas.push(atual); }
    const iso = data.toISOString().slice(0, 10);
    atual.dias.push({ data: iso, feriado: feriados.has(iso), realizado: 0 });
  }
  return { semanas, total: { orcado: centavosVenda.parse(metaCentavos) } };
}

/** Meta em vigor de um registro já salvo (ajuste da gestão ou orçado da planilha). */
export function metaDoRegistro(bruto: unknown) {
  const { demonstrativo, ajustes } = registroSchema.parse(bruto);
  return ajustes.meta ?? demonstrativo.total.orcado;
}
