import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGO, carregarModelo, itemDeProduto, novoPedido, produtoSchema, produtosSemEstoqueDoModelo, produtoVendavel, type Produto } from '@/lib/mimo-pedido';
import { prepararDocumento } from '@/lib/mimo-tira-regras';

// Catálogo sintético do repositório; nenhum dado real.
const db = vi.hoisted(() => ({ rpc: vi.fn(), modelos: [] as unknown[] }));
vi.mock('@tanstack/react-start', () => {
  const chain: Record<string, unknown> = {};
  chain.middleware = () => chain;
  chain.inputValidator = () => chain;
  chain.handler = (fn: unknown) => fn;
  return { createServerFn: () => chain };
});
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {} }));
vi.mock('./mimo-pedido-db', () => ({
  tiraClient: () => ({
    rpc: db.rpc,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { modelos: db.modelos } }) }) }) }),
  }),
}));

const base = (codigo: string) => CATALOGO.find((p) => p.codigo === codigo) as Produto;
const barrinha = base('M001');
const bolo = base('M004');
const esgotada: Produto = { ...barrinha, semEstoque: true };
const catalogo = CATALOGO.map((p) => (p.codigo === barrinha.codigo ? esgotada : p));
const taxas = Array.from({ length: 12 }, () => 0);
const TOKEN = 'a'.repeat(64);

describe('produto sem estoque no Tira-pedido', () => {
  it('a marcação fica no cadastro e é opcional para catálogos antigos', () => {
    expect(produtoSchema.parse(esgotada).semEstoque).toBe(true);
    expect('semEstoque' in produtoSchema.parse(barrinha)).toBe(false);
    expect(produtoVendavel(esgotada)).toBe(false);
    expect(produtoVendavel(barrinha)).toBe(true);
    expect(produtoVendavel({ ...barrinha, semEstoque: false })).toBe(true);
  });

  it('não vira item novo, nem como bonificação', () => {
    expect(() => itemDeProduto(esgotada)).toThrow(/sem estoque/);
    expect(() => itemDeProduto(esgotada, 1, true)).toThrow(/sem estoque/);
  });

  it('modelo de PDV carrega o resto e informa o que ficou de fora', () => {
    const modelo = { id: 'm', nome: 'Modelo sintético', itens: [{ codigo: barrinha.codigo, quantidade: 2 }, { codigo: bolo.codigo, quantidade: 3 }] };
    expect(carregarModelo(modelo, catalogo).map((i) => i.codigo)).toEqual([bolo.codigo]);
    expect(produtosSemEstoqueDoModelo(modelo, catalogo)).toEqual([esgotada.nome]);
  });

  it('o servidor recusa item novo sem estoque, mas mantém o que já estava gravado no pedido', () => {
    const item = itemDeProduto(barrinha, 2);
    const pedido = { ...novoPedido(), itens: [item] };
    expect(() => prepararDocumento(pedido, 'vendedor', catalogo, [], taxas, null)).toThrow(/sem estoque e não pode ser adicionado/);
    expect(() => prepararDocumento({ ...pedido, itens: [{ ...item, brinde: true }] }, 'vendedor', catalogo, [], taxas, null)).toThrow(/sem estoque/);
    const anterior = { ...novoPedido(), itens: [item] };
    const mantido = prepararDocumento({ ...pedido, itens: [{ ...item, quantidade: 3 }] }, 'vendedor', catalogo, [], taxas, anterior);
    expect(mantido.itens[0]).toMatchObject({ codigo: barrinha.codigo, quantidade: 3 });
  });
});

describe('pedido pelo link com produto sem estoque', () => {
  const linha = { empresa_id: 'e', lead_id: 'l', lead_nome: 'Lead sintético', catalogo, expira_em: '2999-01-01T00:00:00Z', usado_em: null };
  beforeEach(() => {
    db.rpc.mockReset();
    db.modelos = [
      { id: 'k1', nome: 'PDV Com esgotado', itens: [{ codigo: barrinha.codigo, quantidade: 4 }, { codigo: bolo.codigo, quantidade: 2 }] },
      { id: 'k2', nome: 'PDV Disponível', itens: [{ codigo: bolo.codigo, quantidade: 2 }] },
    ];
  });

  it('o cliente não vê o produto nem kits que o contêm', async () => {
    db.rpc.mockResolvedValue({ data: [linha], error: null });
    const { carregarLinkPedidoMimo } = await import('./mimo-pedido-publico.functions');
    const r = await (carregarLinkPedidoMimo as unknown as (a: { data: { token: string } }) => Promise<{ catalogo: { codigo: string }[]; kits: { nome: string }[] }>)({ data: { token: TOKEN } });
    expect(r.catalogo.some((p) => p.codigo === barrinha.codigo)).toBe(false);
    expect(r.catalogo.some((p) => p.codigo === bolo.codigo)).toBe(true);
    expect(r.kits.map((k) => k.nome)).toEqual(['Kit Disponível']);
  });

  it('o envio com produto sem estoque é recusado antes de chegar ao banco', async () => {
    db.rpc.mockImplementation(async (nome: string) =>
      nome === 'mimo_tira_link_consultar' ? { data: [linha], error: null } : { data: { numero: 7 }, error: null },
    );
    const { enviarLinkPedidoMimo } = await import('./mimo-pedido-publico.functions');
    const enviar = enviarLinkPedidoMimo as unknown as (a: { data: { token: string; quantidades: Record<string, number> } }) => Promise<unknown>;
    await expect(enviar({ data: { token: TOKEN, quantidades: { [barrinha.codigo]: 2, [bolo.codigo]: 20 } } })).rejects.toThrow(/Sem estoque no momento/);
    expect(db.rpc).not.toHaveBeenCalledWith('mimo_tira_link_enviar', expect.anything());
    await expect(enviar({ data: { token: TOKEN, quantidades: { [barrinha.codigo]: 0, [bolo.codigo]: 20 } } })).resolves.toMatchObject({ recebido: true, numero: 7 });
  });
});
