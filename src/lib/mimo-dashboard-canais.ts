import { diaComercial } from "./mimo-comercial";
import type { OrigemLoja, PedidoLoja } from "./mimo-vendas-ecommerce";

/**
 * Dashboard segmentado por canal de venda (pedido da equipe em 06/12/2026): cada canal tem a própria
 * página no grupo Dashboard, e uma barra de canais troca entre elas. Módulo puro, seguro para o navegador.
 */
export const CANAIS_DASHBOARD = [
  { id: "televendas", rotulo: "Tele Vendas", to: "/mimo" },
  { id: "site", rotulo: "Site", to: "/mimo/canal-site" },
  { id: "mercado_livre", rotulo: "Mercado Livre", to: "/mimo/canal-mercado-livre" },
  { id: "tiktok", rotulo: "TikTok", to: "/mimo/canal-tiktok" },
  { id: "amazon", rotulo: "Amazon", to: "/mimo/canal-amazon" },
] as const;
export type CanalDashboard = (typeof CANAIS_DASHBOARD)[number]["id"];
/** Páginas dos canais além do Tele Vendas (que é a página inicial do painel). */
export const PAGINAS_CANAIS_DASHBOARD = CANAIS_DASHBOARD.filter((c) => c.id !== "televendas").map(
  (c) => c.to,
);
/** Canais cujas vendas ainda não chegam por integração: a página explica em vez de mostrar zero. */
export const CANAIS_SEM_INTEGRACAO: readonly CanalDashboard[] = ["mercado_livre", "tiktok", "amazon"];

const mesValido = (mes: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(mes);
/** Primeiro e último dia do mês "AAAA-MM"; o fim nunca passa de hoje (a consulta recusa datas futuras). */
export function periodoDoMes(mes: string, hoje: string) {
  if (!mesValido(mes)) throw Error("Mês inválido.");
  const [ano, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano, m, 0)).toISOString().slice(0, 10);
  return { inicio: `${mes}-01`, fim: ultimo > hoje ? hoje : ultimo };
}
export function mesAnterior(mes: string) {
  if (!mesValido(mes)) throw Error("Mês inválido.");
  const [ano, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(ano, m - 2, 1)).toISOString().slice(0, 7);
}

export type DiaSite = { dia: string; pedidos: number; valor: number };
export type ResumoSite = {
  pedidos: number;
  valor: number;
  /** Centavos inteiros; null sem pedidos. */
  ticketMedio: number | null;
  dias: DiaSite[];
  lojas: { origem: OrigemLoja; pedidos: number; valor: number }[];
  melhorDia: DiaSite | null;
};

/**
 * Indicadores do site no período: pedidos pagos da loja virtual (já filtrados pelo servidor), pelo dia de
 * criação em São Paulo. Todo dia do período aparece, mesmo sem venda, para a tabela não esconder dia zerado.
 */
export function resumoSite(
  pedidos: Pick<PedidoLoja, "origem" | "id" | "criadoEm" | "valor">[],
  inicio: string,
  fim: string,
): ResumoSite {
  const dias = new Map<string, DiaSite>();
  for (
    let t = Date.parse(`${inicio}T00:00:00Z`), ate = Date.parse(`${fim}T00:00:00Z`);
    t <= ate;
    t += 86_400_000
  ) {
    const dia = new Date(t).toISOString().slice(0, 10);
    dias.set(dia, { dia, pedidos: 0, valor: 0 });
  }
  const lojas = new Map<OrigemLoja, { origem: OrigemLoja; pedidos: number; valor: number }>();
  const vistos = new Set<string>();
  let total = 0;
  let valor = 0;
  for (const p of pedidos) {
    const chave = `${p.origem}:${p.id}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const linha = dias.get(diaComercial(p.criadoEm));
    if (!linha) continue;
    linha.pedidos += 1;
    linha.valor += p.valor;
    total += 1;
    valor += p.valor;
    const loja = lojas.get(p.origem) ?? { origem: p.origem, pedidos: 0, valor: 0 };
    loja.pedidos += 1;
    loja.valor += p.valor;
    lojas.set(p.origem, loja);
  }
  const lista = [...dias.values()];
  const melhor = lista.reduce<DiaSite | null>(
    (m, d) => (d.valor > 0 && (!m || d.valor > m.valor) ? d : m),
    null,
  );
  return {
    pedidos: total,
    valor,
    ticketMedio: total ? Math.round(valor / total) : null,
    dias: lista,
    lojas: [...lojas.values()].sort((a, b) => b.valor - a.valor),
    melhorDia: melhor,
  };
}

/** Variação percentual contra o período anterior, com uma casa; null sem base de comparação. */
export function variacaoPercentual(atual: number, anterior: number) {
  return anterior > 0 ? Math.round(((atual - anterior) * 1000) / anterior) / 10 : null;
}
