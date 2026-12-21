import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { lerPaginasComerciais } from "./mimo-comercial-paginacao";
import { contaNasVendas } from "./mimo-pedido";

const MAX = 20000;
export const STATUS_VENDIDOS = ["confirmado", "faturado", "enviado", "entregue"];

/** Valor que conta como venda, igual às Vendas diárias: o frete cobrado do cliente fica de fora. */
export const valorVendido = (p: { total?: number | null; frete?: number | null; fretePagador?: string | null }) =>
  Number(p.total ?? 0) - (p.fretePagador === "cliente" ? Number(p.frete ?? 0) : 0);

type Extra = { id: string; amostra: string | null; frete: number | null; fretePagador: string | null };
async function lerExtras(supabase: SupabaseClient<Database>, empresaId: string, ids: string[]) {
  const { tiraClient } = await import("./mimo-pedido-db");
  const extras = new Map<string, Extra>();
  for (let i = 0; i < ids.length; i += 200) {
    const r = await tiraClient(supabase).from("mimo_tira_pedidos_seguros")
      .select("id,frete,amostra:documento->>amostra,fretePagador:documento->>fretePagador")
      .eq("empresa_id", empresaId).in("id", ids.slice(i, i + 200));
    if (r.error) throw Error("Não foi possível ler os pedidos.");
    for (const p of (r.data ?? []) as unknown as Extra[]) extras.set(p.id, p);
  }
  return extras;
}

/** Tira da lista os pedidos de amostra e deixa o total em valorVendido, como as Vendas diárias. */
export async function semAmostras<T extends { id: string; total: number }>(
  supabase: SupabaseClient<Database>, empresaId: string, pedidos: T[],
): Promise<T[]> {
  const extras = await lerExtras(supabase, empresaId, pedidos.map((p) => p.id));
  return pedidos
    .filter((p) => contaNasVendas(extras.get(p.id)?.amostra))
    .map((p) => ({ ...p, total: valorVendido({ ...extras.get(p.id), total: p.total }) }));
}

export type PedidoConfirmado = { id: string; lead_id: string; status: string; total: number; primeira_confirmacao: string };

/**
 * A definição única de "convertido" do painel (decisão do usuário, 14/12/2026): pedido confirmado no
 * Tira-pedido (hoje confirmado, faturado, enviado ou entregue), sem amostra, na data da primeira confirmação.
 * Lê com o acesso de quem consulta. Sem `de`, traz todo o histórico até `ate`. Total em centavos, sem o
 * frete cobrado do cliente.
 */
export async function pedidosConfirmados(
  supabase: SupabaseClient<Database>, empresaId: string, de: string | null, ate: string,
): Promise<PedidoConfirmado[]> {
  const { comercialV2 } = await import("./mimo-comercial-v2-db");
  const linhas = await lerPaginasComerciais((off, fim) => {
    let q = comercialV2(supabase).from("mimo_pedidos_conversao")
      .select("id,lead_id,status,total,primeira_confirmacao", { count: "exact" })
      .eq("empresa_id", empresaId).lte("primeira_confirmacao", ate);
    if (de) q = q.gte("primeira_confirmacao", de);
    return q.order("id").range(off, fim);
  }, MAX);
  const vendidos = linhas
    .filter((p) => STATUS_VENDIDOS.includes(p.status) && !!p.primeira_confirmacao)
    .map((p) => ({ ...p, primeira_confirmacao: p.primeira_confirmacao! }));
  const extras = await lerExtras(supabase, empresaId, vendidos.map((p) => p.id));
  return vendidos
    .filter((p) => contaNasVendas(extras.get(p.id)?.amostra))
    .map((p) => ({ ...p, total: valorVendido({ ...extras.get(p.id), total: p.total }) }));
}

export type Conversoes = ReadonlyMap<string, { em: string; valor: number }>;

/** Por lead: a primeira confirmação e a soma dos pedidos confirmados, em reais. */
export function conversoesPorLead(pedidos: PedidoConfirmado[]): Conversoes {
  const porLead = new Map<string, { em: string; centavos: number }>();
  for (const p of pedidos) {
    const atual = porLead.get(p.lead_id);
    porLead.set(p.lead_id, {
      em: atual && Date.parse(atual.em) <= Date.parse(p.primeira_confirmacao) ? atual.em : p.primeira_confirmacao,
      centavos: (atual?.centavos ?? 0) + p.total,
    });
  }
  return new Map([...porLead].map(([id, c]) => [id, { em: c.em, valor: c.centavos / 100 }]));
}
