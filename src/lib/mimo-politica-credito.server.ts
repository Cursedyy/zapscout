import { ehPrimeiraCompra, totalRecebido, type CompraAnterior, type ContextoCredito } from '@/lib/mimo-politica-credito';
import type { Recebimento } from '@/lib/mimo-pedido';

/**
 * Pedidos já faturados da empresa, lidos com a chave de serviço: a regra de primeira compra
 * precisa ver pedidos de outros vendedores, mas só devolve sim/não a quem pergunta.
 */
export async function comprasAnterioresMimo(empresaId: string): Promise<CompraAnterior[]> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { tiraClient } = await import('@/lib/mimo-pedido-db');
  const r = await tiraClient(supabaseAdmin).from('mimo_tira_pedidos').select('id,lead_id,status,documento')
    .eq('empresa_id', empresaId).in('status', ['faturado', 'enviado', 'entregue']);
  if (r.error) throw new Error('Não foi possível conferir o histórico de compras do cliente.');
  return (r.data ?? []).map(p => {
    const doc = p.documento as { faturamento?: { cnpj?: unknown } } | null;
    return { id: p.id, lead_id: p.lead_id, status: p.status, cnpj: typeof doc?.faturamento?.cnpj === 'string' ? doc.faturamento.cnpj : '' };
  });
}

export async function contextoCreditoMimo(empresaId: string, pedido: { id: string | null; leadId: string | null; cnpj: string; recebimentos: ReadonlyArray<Recebimento> }): Promise<ContextoCredito> {
  const anteriores = await comprasAnterioresMimo(empresaId);
  return { primeiraCompra: ehPrimeiraCompra(pedido.id, pedido.leadId, pedido.cnpj, anteriores), recebido: totalRecebido(pedido.recebimentos) };
}
