import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { tiraClient } from './mimo-pedido-db';
import { modeloSchema, produtoSchema, produtoSemEstoque } from './mimo-pedido';
import { PEDIDO_MINIMO_LINK, quantidadesDoKit, type ItemCatalogoLink, type KitLink } from './mimo-pedido-publico';

const hashToken = async (token: string) => {
  const bytes = new TextEncoder().encode(token);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
};
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{40,160}$/);

/** Lê o link pelo hash; recusa link inexistente, usado ou expirado. */
async function linhaDoLink(token: string) {
  const r = await tiraClient(supabaseAdmin).rpc('mimo_tira_link_consultar', { _token_hash: await hashToken(token) });
  if (r.error || !r.data) throw new Error('Este link é inválido, expirou ou já foi utilizado.');
  const row = Array.isArray(r.data) ? r.data[0] : r.data;
  if (!row || row.usado_em || new Date(row.expira_em).getTime() <= Date.now()) throw new Error('Este link expirou ou já foi utilizado.');
  return row;
}

export const criarLinkPedidoMimo = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => z.object({ leadId: z.string().uuid() }).parse(v))
  .handler(async ({ data, context }) => {
    const { exigirMimo } = await import('./mimo-leads.server');
    const acesso = await exigirMimo(context.supabase, context.userId);
    if (!['administrador', 'gestor', 'vendedor'].includes(acesso.papel)) throw new Error('Acesso negado.');
    const token = `${crypto.randomUUID().replaceAll('-', '')}${crypto.randomUUID().replaceAll('-', '')}`;
    const hash = await hashToken(token);
    const expira = new Date(Date.now() + 7 * 86400000).toISOString();
    const r = await tiraClient(supabaseAdmin).rpc('mimo_tira_link_criar', { _empresa: acesso.empresaId, _ator: context.userId, _lead: data.leadId, _token_hash: hash, _expira_em: expira });
    if (r.error) throw new Error('Não foi possível gerar o link.');
    return { token, expiraEm: expira };
  });

export const carregarLinkPedidoMimo = createServerFn({ method: 'GET' })
  .inputValidator((v) => z.object({ token: tokenSchema }).parse(v))
  .handler(async ({ data }) => {
    const row = await linhaDoLink(data.token);
    const cadastro = z.array(produtoSchema).parse(row.catalogo);
    // Produto sem estoque não aparece para o cliente, nem dentro de um kit.
    const semEstoque = new Set(cadastro.filter(produtoSemEstoque).map((p) => p.codigo));
    const catalogo: ItemCatalogoLink[] = cadastro.filter((p) => p.ativo && p.preco !== null && !semEstoque.has(p.codigo)).map(({ codigo, nome, unidade, preco, categoria }) => ({ codigo, nome, unidade, preco: preco as number, categoria }));
    // Kits prontos (modelos do Tira-pedido): só códigos e quantidades, nunca custos.
    const cfg = await tiraClient(supabaseAdmin).from('mimo_tira_config').select('modelos').eq('empresa_id', row.empresa_id).maybeSingle();
    const modelos = z.array(modeloSchema).safeParse(cfg.data?.modelos ?? []);
    const kits: KitLink[] = (modelos.success ? modelos.data : [])
      .filter((m) => !m.itens.some((i) => semEstoque.has(i.codigo)))
      .map((m) => ({ id: m.id, nome: m.nome.replace(/^PDV\s+/i, 'Kit '), itens: Object.entries(quantidadesDoKit(m, catalogo)).map(([codigo, quantidade]) => ({ codigo, quantidade })) }))
      .filter((k) => k.itens.length > 0);
    return { leadNome: String(row.lead_nome ?? ''), catalogo, kits, minimo: PEDIDO_MINIMO_LINK };
  });

export const enviarLinkPedidoMimo = createServerFn({ method: 'POST' })
  .inputValidator((v) => z.object({ token: tokenSchema, quantidades: z.record(z.string().max(30), z.number().int().min(0).max(1000)) }).parse(v))
  .handler(async ({ data }) => {
    // O banco só confere ativo e preço: o estoque é conferido aqui, logo antes de enviar.
    const row = await linhaDoLink(data.token);
    const esgotados = z.array(produtoSchema).parse(row.catalogo).filter((p) => produtoSemEstoque(p) && (data.quantidades[p.codigo] ?? 0) > 0);
    if (esgotados.length) throw new Error(`Sem estoque no momento: ${esgotados.map((p) => p.nome).join(', ')}. Retire do pedido e envie de novo.`);
    const r = await tiraClient(supabaseAdmin).rpc('mimo_tira_link_enviar', { _token_hash: await hashToken(data.token), _quantidades: data.quantidades, _minimo: PEDIDO_MINIMO_LINK });
    if (r.error) {
      if (r.error.message.includes('mínimo')) throw new Error('O pedido mínimo é de R$ 1.500,00.');
      if (r.error.message.includes('link')) throw new Error('Este link expirou ou já foi utilizado.');
      throw new Error('Não foi possível enviar o pedido. Tente novamente.');
    }
    return { recebido: true, numero: (r.data as { numero?: number } | null)?.numero ?? null };
  });
