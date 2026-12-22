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

/**
 * O pedido que vende fecha o lead no CRM (dono, 21/12/2026: só 2 leads em pedido_fechado para 39 pedidos
 * confirmados). Só quando o lead ainda não está lá: recompra, amostra e cancelamento não mexem no lead.
 * Valor em reais pelo valorVendido (o total é em centavos); data = primeira confirmação do pedido, nunca
 * antes da entrada do lead (regra do banco). Os painéis de gestão seguem lendo os pedidos (comConversoes).
 */
export function fechamentoDoLead(
  pedido: { status: string; total: number; frete: number | null; fretePagador: string | null; amostra: unknown },
  lead: { etapa: string; entrada_em: string },
  primeiraConfirmacao: string | null,
  agora = new Date(),
) {
  if (!STATUS_VENDIDOS.includes(pedido.status) || !contaNasVendas(pedido.amostra) || lead.etapa === "pedido_fechado") return null;
  const em = Math.max(Date.parse(primeiraConfirmacao ?? "") || agora.getTime(), Date.parse(lead.entrada_em));
  return {
    etapa: "pedido_fechado",
    valor_pedido: Math.max(0, valorVendido(pedido)) / 100,
    conversao_em: new Date(em).toISOString(),
  };
}

type PedidoDoLead = { id: string; status: string; total: number; frete: number | null; fretePagador: string | null; amostra: unknown; updated_at: string };

/**
 * O primeiro pedido vendido do lead (sem amostra), pela primeira versão vendida de cada pedido; sem versão,
 * a última gravação. É a mesma regra do SQL preparado, para que recompra ou 2º pedido nunca fechem o lead.
 */
export function primeiroPedidoVendido(pedidos: PedidoDoLead[], versoes: { pedido_id: string; created_at: string }[]) {
  const confirmacao = new Map<string, string>();
  for (const v of versoes) {
    const atual = confirmacao.get(v.pedido_id);
    if (!atual || Date.parse(v.created_at) < Date.parse(atual)) confirmacao.set(v.pedido_id, v.created_at);
  }
  let primeiro: { pedido: PedidoDoLead; em: string } | null = null;
  for (const p of pedidos) {
    if (!STATUS_VENDIDOS.includes(p.status) || !contaNasVendas(p.amostra)) continue;
    const em = confirmacao.get(p.id) ?? p.updated_at;
    if (!primeiro || Date.parse(em) < Date.parse(primeiro.em)) primeiro = { pedido: p, em };
  }
  return primeiro;
}

/**
 * Depois de gravar o pedido ou mudar o estado: leva o lead a pedido_fechado (service role, sem autor no
 * histórico, como as escritas do sistema). Uma falha aqui nunca desfaz nem bloqueia o pedido; o SQL
 * docs/migracoes-preparadas/mimo-leads-pedido-fechado.sql corrige o que ficar para trás.
 */
export async function fecharLeadPeloPedidoMimo(empresaId: string, pedidoId: string) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { tiraClient } = await import("./mimo-pedido-db");
    const tira = tiraClient(supabaseAdmin);
    const p = await tira.from("mimo_tira_pedidos").select("lead_id,status").eq("empresa_id", empresaId).eq("id", pedidoId).single();
    const salvo = p.data as unknown as { lead_id: string; status: string } | null;
    if (p.error || !salvo || !STATUS_VENDIDOS.includes(salvo.status)) return;
    // Valor e data vêm do PRIMEIRO pedido vendido do lead, não do que acabou de ser salvo (recompra, 2º pedido).
    const [lead, doLead] = await Promise.all([
      supabaseAdmin.from("mimo_leads").select("etapa,entrada_em").eq("empresa_id", empresaId).eq("id", salvo.lead_id).single(),
      tira.from("mimo_tira_pedidos")
        .select("id,status,total,frete,updated_at,amostra:documento->>amostra,fretePagador:documento->>fretePagador")
        .eq("empresa_id", empresaId).eq("lead_id", salvo.lead_id).in("status", STATUS_VENDIDOS),
    ]);
    if (lead.error || !lead.data || lead.data.etapa === "pedido_fechado" || doLead.error) return;
    const pedidos = (doLead.data ?? []) as unknown as PedidoDoLead[];
    const versoes = await tira.from("mimo_tira_versoes").select("pedido_id,created_at").eq("empresa_id", empresaId)
      .in("pedido_id", pedidos.map((x) => x.id)).in("snapshot->>status", STATUS_VENDIDOS);
    if (versoes.error) return;
    const primeiro = primeiroPedidoVendido(pedidos, (versoes.data ?? []) as unknown as { pedido_id: string; created_at: string }[]);
    const fechamento = primeiro && fechamentoDoLead(primeiro.pedido, lead.data, primeiro.em);
    if (fechamento) await supabaseAdmin.from("mimo_leads").update(fechamento)
      .eq("empresa_id", empresaId).eq("id", salvo.lead_id).neq("etapa", "pedido_fechado")
      // Já teve conversão e a equipe reabriu: não volta sozinho para pedido fechado.
      .is("conversao_em", null);
  } catch {
    // O pedido já está gravado; o SQL preparado cobre o lead que ficar sem fechar.
  }
}
