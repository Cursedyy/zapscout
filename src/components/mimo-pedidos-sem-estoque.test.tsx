// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CATALOGO, itemDeProduto, type Produto } from '@/lib/mimo-pedido';
import { CAIXAS_PADRAO } from '@/lib/mimo-tira-regras';
import type { ContextoTira } from './mimo-pedido-editor';
import { TabelaProdutosPedido } from './mimo-pedido-itens';
import { ConfigTira } from './mimo-tira-config';

// Catálogo sintético do repositório; nenhum dado real.
const gravar = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-start', () => {
  const chain: Record<string, unknown> = {};
  chain.middleware = () => chain;
  chain.inputValidator = () => chain;
  chain.handler = () => vi.fn();
  return { useServerFn: (fn: unknown) => fn, createServerFn: () => chain };
});
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/lib/mimo-frete.functions', () => ({ cotarFreteMimo: vi.fn(), confirmarOrigemFreteMimo: vi.fn() }));
vi.mock('@/lib/mimo-pedido.functions', () => ({ configurarTiraMimo: gravar }));
afterEach(cleanup);

const barrinha = CATALOGO.find((p) => p.codigo === 'M001') as Produto;
const bolo = CATALOGO.find((p) => p.codigo === 'M004') as Produto;
const comEsgotado = CATALOGO.map((p) => (p.codigo === barrinha.codigo ? { ...p, semEstoque: true } : p));

describe('Tira-pedido · produto sem estoque', () => {
  it('a tabela mostra o selo e não deixa digitar quantidade', () => {
    render(<TabelaProdutosPedido catalogo={comEsgotado} itens={[]} totalProdutos={0} editavel podeVerCustoBrinde={false} onAlterarItens={vi.fn()} onAdicionarProduto={vi.fn()} />);
    const linha = screen.getByText(barrinha.nome).closest('tr')!;
    expect(within(linha).getByText('Sem estoque')).toBeTruthy();
    expect(within(linha).getByText('Indisponível')).toBeTruthy();
    expect(within(linha).queryByRole('textbox')).toBeNull();
    const outra = screen.getByText(bolo.nome).closest('tr')!;
    expect(within(outra).getByRole('textbox')).toBeTruthy();
  });

  it('item já gravado no pedido continua editável mesmo sem estoque', () => {
    const item = itemDeProduto(barrinha, 3);
    render(<TabelaProdutosPedido catalogo={comEsgotado} itens={[item]} totalProdutos={0} editavel podeVerCustoBrinde={false} onAlterarItens={vi.fn()} onAdicionarProduto={vi.fn()} />);
    const linha = screen.getByText(barrinha.nome).closest('tr')!;
    expect(within(linha).getByText('Sem estoque')).toBeTruthy();
    expect((within(linha).getByRole('textbox') as HTMLInputElement).value).toBe('3');
  });

  it('a gestão marca sem estoque na lista do catálogo e grava na hora', async () => {
    gravar.mockResolvedValue({ salvo: true });
    const refresh = vi.fn();
    const contexto = {
      papel: 'gestor', disponivel: true, configVersao: 'v1', catalogo: CATALOGO, modelos: [], taxas: Array(12).fill(0), brindes: [], caixas: CAIXAS_PADRAO,
    } as unknown as ContextoTira;
    render(<ConfigTira contexto={contexto} area="catalogo" refresh={refresh} />);
    const linha = screen.getByText(barrinha.nome).closest('tr')!;
    await userEvent.setup().click(within(linha).getByRole('checkbox', { name: 'Sem estoque' }));
    await waitFor(() => expect(gravar).toHaveBeenCalledTimes(1));
    const enviado = gravar.mock.calls[0][0].data.catalogo as Produto[];
    expect(enviado.find((p) => p.codigo === barrinha.codigo)?.semEstoque).toBe(true);
    expect(enviado.find((p) => p.codigo === bolo.codigo)?.semEstoque).toBeUndefined();
    expect(await screen.findByText(/marcado como sem estoque/)).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
  });

  it('vendedor vê o selo mas não tem a opção de marcar', () => {
    const contexto = {
      papel: 'vendedor', disponivel: true, configVersao: 'v1', catalogo: comEsgotado, modelos: [], taxas: Array(12).fill(0), brindes: [], caixas: CAIXAS_PADRAO,
    } as unknown as ContextoTira;
    render(<ConfigTira contexto={contexto} area="catalogo" refresh={vi.fn()} />);
    const linha = screen.getByText(barrinha.nome).closest('tr')!;
    expect(within(linha).getByText('Sem estoque')).toBeTruthy();
    expect(within(linha).queryByRole('checkbox')).toBeNull();
  });

  it('o lápis abre o produto na edição e leva a tela até o formulário', async () => {
    const rolar = vi.fn();
    Element.prototype.scrollIntoView = rolar;
    const contexto = {
      papel: 'gestor', disponivel: true, configVersao: 'v1', catalogo: CATALOGO, modelos: [], taxas: Array(12).fill(0), brindes: [], caixas: CAIXAS_PADRAO,
    } as unknown as ContextoTira;
    render(<ConfigTira contexto={contexto} area="catalogo" refresh={vi.fn()} cadastroDireto />);
    await userEvent.setup().click(screen.getByRole('button', { name: `Editar ${bolo.codigo}` }));
    expect((screen.getByLabelText('Produto nome') as HTMLInputElement).value).toBe(bolo.nome);
    await waitFor(() => expect(rolar).toHaveBeenCalled());
    expect(rolar.mock.contexts[0]).toBe(screen.getByText('Produto em edição').closest('div')!.parentElement);
  });
});
