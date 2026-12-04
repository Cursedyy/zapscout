import { contaNasVendas } from "./mimo-pedido";

export const CANAIS_VENDA = [
  ["venda_direta", "Venda direta (supermercados e farmácias)"],
  ["venda_indireta", "Venda indireta (distribuidores)"],
  ["tele_vendas", "Tele vendas"],
  ["ecommerce", "E-commerce"],
  ["mercado_livre", "Mercado Livre"],
  ["tiktok", "Tiktok"],
  ["amazon", "Amazon"],
  ["sem_canal", "Sem canal"],
] as const;
export type CanalVenda = (typeof CANAIS_VENDA)[number][0];
export const rotuloCanal = Object.fromEntries(CANAIS_VENDA) as Record<CanalVenda, string>;

/**
 * Decisão de 04/12/2026: todo pedido feito no painel (Tira-pedido) é Tele vendas, seja qual for o canal
 * que um pedido antigo tenha gravado. Os demais canais só recebem vendas por integração via API.
 */
export const CANAL_DO_PAINEL = "tele_vendas" satisfies CanalVenda;
/** Canais que dependem de integração via API (nenhuma conectada ainda), na ordem da tela. */
export const CANAIS_POR_API = CANAIS_VENDA.filter(
  ([canal]) => canal !== CANAL_DO_PAINEL && canal !== "sem_canal",
);

export type VendaCanalEntrada = {
  id: string;
  leadId: string | null;
  cliente: string;
  total: number;
  createdAt: string;
  status: string;
  /** documento.amostra do pedido; amostra não é venda. */
  amostra?: unknown;
};
export type VendaCanalMes = { mes: string; canal: CanalVenda; pedidos: number; valor: number };
export type ClienteVendaCanal = { mes: string; canal: CanalVenda; leadId: string | null; cliente: string; pedidos: number; valor: number };

export const mesBrasilia = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date(iso));

/** Pedidos do painel por mês, todos em Tele vendas; rascunhos, cancelados e amostras ficam de fora. */
export function agregarVendasPorCanal(vendas: VendaCanalEntrada[], inicio: string, fim: string) {
  const meses = new Map<string, VendaCanalMes>();
  const clientes = new Map<string, ClienteVendaCanal>();
  for (const venda of vendas) {
    const mes = mesBrasilia(venda.createdAt);
    if (mes < inicio.slice(0, 7) || mes > fim.slice(0, 7) || ["rascunho", "cancelado"].includes(venda.status)) continue;
    if (!contaNasVendas(venda.amostra)) continue;
    const canal: CanalVenda = CANAL_DO_PAINEL;
    const chave = `${mes}|${canal}`;
    const atual = meses.get(chave) ?? { mes, canal, pedidos: 0, valor: 0 };
    atual.pedidos += 1; atual.valor += venda.total;
    meses.set(chave, atual);
    const clienteChave = `${mes}|${canal}|${venda.leadId ?? `pedido:${venda.id}`}`;
    const cliente = clientes.get(clienteChave) ?? { mes, canal, leadId: venda.leadId, cliente: venda.cliente || "Cliente sem nome", pedidos: 0, valor: 0 };
    cliente.pedidos += 1; cliente.valor += venda.total;
    clientes.set(clienteChave, cliente);
  }
  return { meses: [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes) || a.canal.localeCompare(b.canal)), clientes: [...clientes.entries()] };
}
