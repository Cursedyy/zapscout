import { beforeEach, expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ exigir: vi.fn(), capacidade: vi.fn(), from: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => {
  const b = { middleware: () => b, inputValidator: () => b, handler: (h: unknown) => h }; return b;
} }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('./mimo-leads.server', () => ({ exigirMimo: f.exigir }));
vi.mock('./mimo-comercial-v2.server', () => ({ capacidadeComercial: f.capacidade }));
vi.mock('./mimo-comercial-v2-db', () => ({ comercialV2: (db: unknown) => db }));
import { conversaoPedidosMimo } from './mimo-comercial-conversao.functions';
const filtro = { inicio: '2026-11-01', fim: '2026-11-28', campanha: 'Campanha A', origem: 'meta_ads' };
let consultas: { tabela: string; filtros: [string, string][] }[];
beforeEach(() => {
  vi.resetAllMocks(); consultas = [];
  f.exigir.mockResolvedValue({ empresaId: 'empresa', papel: 'administrador' });
  f.capacidade.mockResolvedValue(true);
  f.from.mockImplementation((tabela: string) => {
    const filtros: [string, string][] = []; consultas.push({ tabela, filtros });
    const q = { select: () => q, eq: (k: string, v: string) => { filtros.push([k, v]); return q; },
      gte: (k: string, v: string) => { filtros.push([k, v]); return q; },
      lte: (k: string, v: string) => { filtros.push([k, v]); return q; }, order: () => q,
      in: async () => ({ error: null, data: [{ id: 'amostra', amostra: 'true' }] }),
      range: async () => {
        const lead = { id: 'certo', entrada_em: '2026-11-02T12:00:00Z', origem: 'meta_ads', campanha_origem: 'Campanha A' };
        const pedido = { id: 'venda', lead_id: 'certo', status: 'confirmado', total: 10000, primeira_confirmacao: '2026-11-03T12:00:00Z' };
        const data = tabela === 'mimo_leads' ? [lead, { ...lead, id: 'origem', origem: 'whatsapp' }, { ...lead, id: 'campanha', campanha_origem: 'Outra' }, { ...lead, id: 'antigo', entrada_em: '2026-10-30T12:00:00Z' }]
          : [pedido, pedido, { ...pedido, id: 'amostra', total: 99 }, ...['origem', 'campanha', 'antigo'].map(lead_id => ({ ...pedido, lead_id })), { ...pedido, primeira_confirmacao: '2026-11-29T03:00:00Z' }, { ...pedido, status: 'cancelado' }];
        return { data, count: data.length, error: null };
      } }; return q;
  });
});
const executar = () => (conversaoPedidosMimo as unknown as (v: unknown) => Promise<any>)({ context: { supabase: { from: f.from }, userId: 'usuario' }, data: filtro });
it('usa a mesma coorte por campanha, origem e período, deduplicando clientes', async () => {
  expect(await executar()).toMatchObject({ disponivel: true, leads: 1, clientes: 1, pedidos: 2, taxa: 100, valorConfirmado: 20000 });
  expect(consultas.every(c => c.filtros.some(([k, v]) => k === 'empresa_id' && v === 'empresa'))).toBe(true);
  expect(consultas[1].tabela).toBe('mimo_pedidos_conversao');
  expect(consultas[1].filtros).toContainEqual(['primeira_confirmacao', '2026-11-29T02:59:59.999Z']);
});
it.each(['marketing', 'lider_marketing', 'administrativo'])('%s não consulta pedidos nem receita', async papel => {
  f.exigir.mockResolvedValue({ empresaId: 'empresa', papel });
  expect(await executar()).toMatchObject({ disponivel: false });
  expect(f.from).not.toHaveBeenCalled();
});
it('capacidade desativada não recorre aos fechamentos manuais', async () => {
  f.capacidade.mockResolvedValue(false);
  expect(await executar()).toMatchObject({ disponivel: false, motivo: expect.any(String) });
  expect(f.from).not.toHaveBeenCalled();
});
