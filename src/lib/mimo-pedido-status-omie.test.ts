import { expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => {
  const b = { middleware: () => b, inputValidator: () => b, handler: (h: unknown) => h };
  return b;
} }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: f }));
import { alterarStatusPedidoMimo } from './mimo-pedido.functions';

it('recusa faturamento direto mesmo com data enviada, sem ler nem escrever no banco', async () => {
  await expect((alterarStatusPedidoMimo as unknown as (args: unknown) => Promise<unknown>)({
    context: { userId: 'ator', supabase: f },
    data: { id: 'pedido', versao: 1, status: 'faturado', faturadoEm: '2026-11-28', motivo: null },
  })).rejects.toThrow(/NF-e autorizada e conciliada no Omie/);
  expect(f.from).not.toHaveBeenCalled();
  expect(f.rpc).not.toHaveBeenCalled();
});
