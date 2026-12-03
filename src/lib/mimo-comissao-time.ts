// Client-safe commission of the internal sales team (Tira-pedido order owners), by payment method.
// Money in integer cents, rates in basis points (bps), multiplier in percent (200 = 2×).
import { calcularComissaoCentavos, formatarBps } from "./mimo-representantes-comerciais";
import {
  vendasPorVendedor,
  type LinhaVendasVendedor,
  type PedidoVenda,
} from "./mimo-vendas-vendedor";

export { formatarBps };
export const FORMAS_COMISSAO = ["pix", "cartao", "boleto"] as const;
export type FormaComissao = (typeof FORMAS_COMISSAO)[number];
export const ROTULO_FORMA: Record<FormaComissao, string> = {
  pix: "Pix",
  cartao: "Cartão",
  boleto: "Boleto",
};

export type TaxasComissao = {
  vigenteDesde: string; // AAAA-MM-01
  pixBps: number;
  cartaoBps: number;
  boletoBps: number;
  /** Taxas de quem bateu a meta do mês. */
  pixMetaBps: number;
  cartaoMetaBps: number;
  boletoMetaBps: number;
  versao: number;
};
export type MetaComissao = {
  vendedorId: string;
  vigenteDesde: string;
  metaCentavos: number | null;
  versao: number;
};

/** Taxas combinadas com a gestão (base: boleto 2%, Pix e cartão 3%; meta batida: boleto 4%, Pix e cartão 5%). Usadas também
 * enquanto a migração 0078 não foi aplicada; a migração grava exatamente estes valores. */
export const TAXAS_PADRAO: TaxasComissao = {
  vigenteDesde: "2000-01-01",
  pixBps: 300,
  cartaoBps: 300,
  boletoBps: 200,
  pixMetaBps: 500,
  cartaoMetaBps: 500,
  boletoMetaBps: 400,
  versao: 0,
};

const FATURADOS = new Set(["faturado", "enviado", "entregue"]);
const contaComoVenda = (status: string) => status !== "rascunho" && status !== "cancelado";

/** Base da META mensal (decisão do usuário em 2026-12-03): o VENDIDO no mês, ou seja, todo pedido que
 * conta como venda (nem rascunho nem cancelado). Para medir sobre o faturado, troque só esta função. */
export function valorParaMeta(p: { total: number; status: string }) {
  return contaComoVenda(p.status) ? p.total : 0;
}
/** Base da COMISSÃO: só pedidos faturados, enviados ou entregues. */
export const valorParaComissao = (p: { total: number; status: string }) =>
  FATURADOS.has(p.status) ? p.total : 0;

export type PedidoComissao = PedidoVenda & {
  forma: string | null;
  /** Mês-calendário de criação em São Paulo, AAAA-MM-01. */
  mes: string;
  /** Criado dentro do período escolhido (De/Até). Pedidos fora dele só entram na apuração da meta do mês. */
  noPeriodo: boolean;
};

export type MesComissao = {
  mes: string;
  meta: number | null;
  realizado: number;
  bateu: boolean;
  faturado: Record<FormaComissao, number>;
  comissao: Record<FormaComissao, number>;
};
export type SituacaoMeta = "sim" | "nao" | "parcial" | "sem meta";
export type LinhaComissao = LinhaVendasVendedor & {
  faturadoForma: Record<FormaComissao, number>;
  /** Faturado sem forma de pagamento reconhecida (não gera comissão). */
  faturadoSemForma: number;
  comissaoForma: Record<FormaComissao, number> | null;
  comissao: number | null;
  meta: number | null;
  realizadoMeta: number;
  atingidoBps: number | null;
  bateu: SituacaoMeta;
  meses: MesComissao[];
};

const zeros = (): Record<FormaComissao, number> => ({ pix: 0, cartao: 0, boleto: 0 });
const ehForma = (f: string | null): f is FormaComissao =>
  (FORMAS_COMISSAO as readonly string[]).includes(f ?? "");

/** Comissão = faturado × bps / 10000, meio para cima, em BigInt (mesma regra dos representantes). */
export const comissaoCentavos = calcularComissaoCentavos;

/** Linha vigente no mês: a mais recente com vigenteDesde <= mês. */
export function vigenteNoMes<T extends { vigenteDesde: string }>(
  linhas: T[],
  mes: string,
): T | null {
  let melhor: T | null = null;
  for (const l of linhas)
    if (l.vigenteDesde <= mes && (!melhor || l.vigenteDesde > melhor.vigenteDesde)) melhor = l;
  return melhor;
}
export const taxasDoMes = (taxas: TaxasComissao[], mes: string) =>
  vigenteNoMes(taxas, mes) ?? TAXAS_PADRAO;
export function metaDoMes(metas: MetaComissao[], vendedorId: string, mes: string) {
  return (
    vigenteNoMes(
      metas.filter((m) => m.vendedorId === vendedorId),
      mes,
    )?.metaCentavos ?? null
  );
}
export function bpsDaForma(t: TaxasComissao, f: FormaComissao, bateuMeta = false) {
  if (bateuMeta)
    return f === "pix" ? t.pixMetaBps : f === "cartao" ? t.cartaoMetaBps : t.boletoMetaBps;
  return f === "pix" ? t.pixBps : f === "cartao" ? t.cartaoBps : t.boletoBps;
}

/**
 * Vendas do período por responsável, com faturado e comissão por forma de pagamento.
 * A meta é apurada por mês-calendário inteiro (por isso `pedidos` traz os meses completos que o
 * período toca); a comissão incide só sobre o faturado criado dentro do período, com a taxa do mês
 * (base, ou a taxa "meta batida" da forma se a meta daquele mês foi batida). "Sem responsável" não tem comissão.
 */
export function apurarComissoes(
  pedidos: PedidoComissao[],
  nomes: Map<string, string>,
  taxas: TaxasComissao[],
  metas: MetaComissao[],
): LinhaComissao[] {
  const base = vendasPorVendedor(
    pedidos.filter((p) => p.noPeriodo),
    nomes,
  );
  const porVendedorMes = new Map<string, Map<string, PedidoComissao[]>>();
  for (const p of pedidos) {
    const chave = p.responsavelId ?? "";
    const meses = porVendedorMes.get(chave) ?? new Map<string, PedidoComissao[]>();
    meses.set(p.mes, [...(meses.get(p.mes) ?? []), p]);
    porVendedorMes.set(chave, meses);
  }
  return base.map((l) => {
    const faturadoForma = zeros();
    let faturadoSemForma = 0;
    const meses: MesComissao[] = [];
    for (const [mes, doMes] of [
      ...(
        porVendedorMes.get(l.responsavelId ?? "") ?? new Map<string, PedidoComissao[]>()
      ).entries(),
    ].sort()) {
      const t = taxasDoMes(taxas, mes);
      const meta = l.responsavelId ? metaDoMes(metas, l.responsavelId, mes) : null;
      const realizado = doMes.reduce((s, p) => s + valorParaMeta(p), 0);
      const bateu = meta !== null && realizado >= meta;
      const faturado = zeros();
      for (const p of doMes) {
        if (!p.noPeriodo) continue;
        const v = valorParaComissao(p);
        if (ehForma(p.forma)) faturado[p.forma] += v;
        else faturadoSemForma += v;
      }
      const comissao = zeros();
      for (const f of FORMAS_COMISSAO) {
        faturadoForma[f] += faturado[f];
        comissao[f] = comissaoCentavos(faturado[f], bpsDaForma(t, f, bateu));
      }
      meses.push({ mes, meta, realizado, bateu, faturado, comissao });
    }
    const comMeta = meses.filter((m) => m.meta !== null);
    const meta = comMeta.length ? comMeta.reduce((s, m) => s + (m.meta ?? 0), 0) : null;
    const realizadoMeta = (comMeta.length ? comMeta : meses).reduce((s, m) => s + m.realizado, 0);
    const batidas = comMeta.filter((m) => m.bateu).length;
    const bateu: SituacaoMeta = !comMeta.length
      ? "sem meta"
      : batidas === comMeta.length
        ? "sim"
        : batidas
          ? "parcial"
          : "nao";
    let comissaoForma: Record<FormaComissao, number> | null = null;
    if (l.responsavelId) {
      comissaoForma = zeros();
      for (const m of meses) for (const f of FORMAS_COMISSAO) comissaoForma[f] += m.comissao[f];
    }
    return {
      ...l,
      faturadoForma,
      faturadoSemForma,
      comissaoForma,
      comissao: comissaoForma ? FORMAS_COMISSAO.reduce((s, f) => s + comissaoForma[f], 0) : null,
      meta,
      realizadoMeta,
      atingidoBps: meta ? Number((BigInt(realizadoMeta) * 10000n) / BigInt(meta)) : null,
      bateu,
      meses,
    };
  });
}

/** Meses-calendário (AAAA-MM-01) que o período De/Até toca, e os limites para buscar os pedidos. */
export function mesesDoPeriodo(inicio: string, fim: string) {
  const meses: string[] = [];
  let ano = Number(inicio.slice(0, 4));
  let mes = Number(inicio.slice(5, 7));
  const ultimo = fim.slice(0, 7);
  for (let i = 0; i < 240; i++) {
    const m = `${ano}-${String(mes).padStart(2, "0")}`;
    meses.push(`${m}-01`);
    if (m >= ultimo) break;
    mes++;
    if (mes === 13) {
      mes = 1;
      ano++;
    }
  }
  const [a, m] = ultimo.split("-").map(Number);
  return {
    meses,
    buscarDe: meses[0],
    buscarAte: new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10),
  };
}

const diaSaoPaulo = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
/** Data (AAAA-MM-DD) de um instante no fuso de São Paulo. */
export const diaEmSaoPaulo = (iso: string) => diaSaoPaulo.format(new Date(iso));

// ---------- Texto e CSV ----------
export const ROTULO_SITUACAO: Record<SituacaoMeta, string> = {
  sim: "Sim",
  nao: "Não",
  parcial: "Em parte dos meses",
  "sem meta": "Sem meta",
};
/** Centavos como "1234,56" sem ponto flutuante. */
export function decimalCsv(centavos: number) {
  const sinal = centavos < 0 ? "-" : "";
  const abs = Math.abs(centavos);
  return `${sinal}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}
type Celula = string | number | null;
function celula(v: Celula) {
  if (v === null) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const dataBr = (iso: string) => iso.split("-").reverse().join("/");

/** CSV pt-BR (BOM, separador ;), células neutralizadas contra fórmulas; sem IDs internos. */
export function csvComissaoTime(
  linhas: LinhaComissao[],
  inicio: string,
  fim: string,
  taxas: TaxasComissao,
) {
  const cab = [
    "Vendedor",
    "Pedidos",
    "Valor vendido (R$)",
    "Faturado (R$)",
    "Faturado Pix (R$)",
    "Faturado Cartão (R$)",
    "Faturado Boleto (R$)",
    "Faturado sem forma (R$)",
    "Meta (R$)",
    "Realizado para a meta (R$)",
    "Atingido (%)",
    "Bateu a meta",
    "Comissão Pix (R$)",
    "Comissão Cartão (R$)",
    "Comissão Boleto (R$)",
    "Comissão total (R$)",
    "Cancelados",
  ];
  const corpo: Celula[][] = linhas.map((l) => [
    l.nome,
    l.pedidos,
    decimalCsv(l.valor),
    decimalCsv(l.faturado),
    decimalCsv(l.faturadoForma.pix),
    decimalCsv(l.faturadoForma.cartao),
    decimalCsv(l.faturadoForma.boleto),
    decimalCsv(l.faturadoSemForma),
    l.meta === null ? null : decimalCsv(l.meta),
    decimalCsv(l.realizadoMeta),
    l.atingidoBps === null ? null : formatarBps(l.atingidoBps).replace("%", ""),
    ROTULO_SITUACAO[l.bateu],
    l.comissaoForma ? decimalCsv(l.comissaoForma.pix) : null,
    l.comissaoForma ? decimalCsv(l.comissaoForma.cartao) : null,
    l.comissaoForma ? decimalCsv(l.comissaoForma.boleto) : null,
    l.comissao === null ? null : decimalCsv(l.comissao),
    l.cancelados,
  ]);
  const topo: Celula[][] = [
    ["Comissão do time comercial (MiMo · Tira-pedido)"],
    ["Valores só de produtos (itens com descontos), sem frete e sem taxa do cartão"],
    ["Pedidos criados de", dataBr(inicio), "até", dataBr(fim)],
    ["Taxas (mês de Até)", "Pix", "Cartão", "Boleto"],
    ["Base", formatarBps(taxas.pixBps), formatarBps(taxas.cartaoBps), formatarBps(taxas.boletoBps)],
    [
      "Meta batida",
      formatarBps(taxas.pixMetaBps),
      formatarBps(taxas.cartaoMetaBps),
      formatarBps(taxas.boletoMetaBps),
    ],
    [],
  ];
  return "﻿" + [...topo, cab, ...corpo].map((l) => l.map(celula).join(";")).join("\r\n") + "\r\n";
}
