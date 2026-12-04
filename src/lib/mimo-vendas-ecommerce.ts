import { z } from "zod";
import { centavosNuvem } from "./mimo-carrinhos";
import { mesBrasilia, type ClienteVendaCanal, type VendaCanalMes } from "./mimo-vendas-canal";

/**
 * Canal E-commerce (decisão de 04/12/2026): vendas lidas da API da própria loja, nunca do Omie.
 * A loja migrou da Nuvem Shop para a Shopify: os pedidos já sincronizados da Nuvem Shop ficam como
 * histórico e os novos vêm da Shopify. Conta só pedido pago (ou com reembolso parcial), não cancelado,
 * não de teste, em BRL, pelo mês de criação em São Paulo.
 */
export type OrigemLoja = "shopify" | "nuvemshop";
export const ROTULO_LOJA: Record<OrigemLoja, string> = { shopify: "Loja Shopify", nuvemshop: "Loja Nuvem Shop (histórico)" };
export type PedidoLoja = { origem: OrigemLoja; id: string; numero: string; criadoEm: string; valor: number };
export type IgnoradosLoja = { teste: number; cancelados: number; naoPagos: number; outraMoeda: number; invalidos: number };
const ignoradosVazio = (): IgnoradosLoja => ({ teste: 0, cancelados: 0, naoPagos: 0, outraMoeda: 0, invalidos: 0 });

/** Status financeiros da Shopify que contam como venda. */
export const PAGOS_SHOPIFY = ["PAID", "PARTIALLY_REFUNDED"] as const;
const pedidoShopifySchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  createdAt: z.string().min(10),
  test: z.boolean(),
  cancelledAt: z.string().nullable(),
  displayFinancialStatus: z.string().nullable(),
  // Subtotal atual: itens após descontos e devoluções, sem frete (o mesmo critério do líquido das NFs).
  currentSubtotalPriceSet: z.object({ shopMoney: z.object({ amount: z.string(), currencyCode: z.string() }) }),
});
export function normalizarPedidosShopify(nodes: unknown[]) {
  const pedidos: PedidoLoja[] = [];
  const ignorados = ignoradosVazio();
  for (const bruto of nodes) {
    const r = pedidoShopifySchema.safeParse(bruto);
    if (!r.success) { ignorados.invalidos++; continue; }
    const p = r.data;
    if (p.test) { ignorados.teste++; continue; }
    if (p.cancelledAt) { ignorados.cancelados++; continue; }
    if (!(PAGOS_SHOPIFY as readonly string[]).includes(p.displayFinancialStatus ?? "")) { ignorados.naoPagos++; continue; }
    if (p.currentSubtotalPriceSet.shopMoney.currencyCode !== "BRL") { ignorados.outraMoeda++; continue; }
    let valor: number;
    try { valor = centavosNuvem(p.currentSubtotalPriceSet.shopMoney.amount); } catch { ignorados.invalidos++; continue; }
    pedidos.push({ origem: "shopify", id: p.id, numero: p.name, criadoEm: p.createdAt, valor });
  }
  return { pedidos, ignorados };
}

export type LinhaPedidoNuvem = {
  pedido_id: string; numero: string; status: string; pagamento: string; total: number; moeda: string; origem_created_at: string | null;
};
/** Pedidos da Nuvem Shop já sincronizados (total em centavos, como a Nuvem Shop informa: com frete). */
export function normalizarPedidosNuvem(linhas: LinhaPedidoNuvem[]) {
  const pedidos: PedidoLoja[] = [];
  const ignorados = ignoradosVazio();
  for (const l of linhas) {
    if (!l.origem_created_at) { ignorados.invalidos++; continue; }
    if (l.status === "cancelled") { ignorados.cancelados++; continue; }
    if (!["paid", "partially_refunded"].includes(l.pagamento)) { ignorados.naoPagos++; continue; }
    if (l.moeda !== "BRL") { ignorados.outraMoeda++; continue; }
    pedidos.push({ origem: "nuvemshop", id: l.pedido_id, numero: `#${l.numero}`, criadoEm: l.origem_created_at, valor: Number(l.total) });
  }
  return { pedidos, ignorados };
}

/** Linhas do canal E-commerce por mês; "clientes" agrupa por loja (a API não expõe o nome do comprador). */
export function agregarVendasEcommerce(pedidos: PedidoLoja[], inicio: string, fim: string) {
  const meses = new Map<string, VendaCanalMes>();
  const clientes = new Map<string, ClienteVendaCanal>();
  const vistos = new Set<string>();
  for (const p of pedidos) {
    const chaveUnica = `${p.origem}:${p.id}`;
    if (vistos.has(chaveUnica)) continue;
    vistos.add(chaveUnica);
    const mes = mesBrasilia(p.criadoEm);
    if (mes < inicio.slice(0, 7) || mes > fim.slice(0, 7)) continue;
    const linha = meses.get(mes) ?? { mes, canal: "ecommerce" as const, pedidos: 0, valor: 0 };
    linha.pedidos += 1; linha.valor += p.valor;
    meses.set(mes, linha);
    const chave = `${mes}|ecommerce|loja:${p.origem}`;
    const c = clientes.get(chave) ?? { mes, canal: "ecommerce" as const, leadId: null, cliente: ROTULO_LOJA[p.origem], pedidos: 0, valor: 0 };
    c.pedidos += 1; c.valor += p.valor;
    clientes.set(chave, c);
  }
  return { meses: [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes)), clientes: [...clientes.entries()] };
}
