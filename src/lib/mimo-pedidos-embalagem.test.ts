import { describe, expect, it } from 'vitest';
import { CATALOGO, calcularPedido, itemDeProduto, itemSchema, novoPedido, pedidoSchema, type ItemPedido, type Produto } from '@/lib/mimo-pedido';
import {
  caixasDisponiveis, caixasParaUnidades, comCaixas, comQuantidade, conferirEmbalagem, maximoCaixas,
  textoConversao, textoQuantidade, trocarModo,
} from '@/lib/mimo-pedido-embalagem';
import { compararVersoes, prepararDocumento } from '@/lib/mimo-tira-regras';
import { linhasProposta, linhasTabelaProposta } from '@/lib/mimo-proposta';

const produto = (codigo: string) => CATALOGO.find((p) => p.codigo === codigo) as Produto;
const barrinha = produto('M001'); // display: caixa P 4, G 8
const bolo = produto('M004'); // misturinha: caixa P 8, G 16
const geleia = produto('M030'); // geleia: sem caixa P, G 12

describe('Tira-pedido · lançar itens em caixas', () => {
  it('converte caixas em unidades de venda pela capacidade do produto', () => {
    expect(caixasParaUnidades(barrinha, 'G', 3)).toBe(24);
    expect(caixasParaUnidades(barrinha, 'P', 2)).toBe(8);
    expect(caixasParaUnidades(bolo, 'P', 1)).toBe(8);
    expect(caixasParaUnidades(bolo, 'G', 2)).toBe(32);
    expect(caixasParaUnidades(geleia, 'G', 2)).toBe(24);
    const item = comCaixas(itemDeProduto(barrinha), barrinha, 'G', 3);
    expect(item).toMatchObject({ quantidade: 24, embalagem: { tipo: 'G', caixas: 3 } });
    expect(textoConversao(item, item.embalagem!, item.quantidade)).toBe('3 caixas G = 24 displays');
    expect(textoQuantidade(item)).toBe('24 displays (3 caixas G)');
    expect(textoQuantidade(comCaixas(itemDeProduto(bolo), bolo, 'P', 1))).toBe('8 unidades (1 caixa P)');
  });

  it('esconde caixas sem capacidade e respeita o limite de 1000 unidades', () => {
    expect(caixasDisponiveis(barrinha)).toEqual(['P', 'G']);
    expect(caixasDisponiveis(geleia)).toEqual(['G']);
    expect(caixasDisponiveis({ caixaP: null, caixaG: undefined })).toEqual([]);
    expect(() => caixasParaUnidades(geleia, 'P', 1)).toThrow(/sem capacidade/);
    expect(maximoCaixas(barrinha, 'G')).toBe(125);
    expect(maximoCaixas(geleia, 'G')).toBe(83);
    expect(caixasParaUnidades(barrinha, 'G', 125)).toBe(1000);
    expect(() => caixasParaUnidades(barrinha, 'G', 126)).toThrow(/Máximo de 125 caixas G/);
    expect(() => caixasParaUnidades(barrinha, 'G', 0)).toThrow();
  });

  it('volta para Unidades quando a quantidade não fecha caixas inteiras', () => {
    const item = comCaixas(itemDeProduto(barrinha), barrinha, 'G', 3);
    expect(comQuantidade(item, 32, barrinha)).toMatchObject({ quantidade: 32, embalagem: { tipo: 'G', caixas: 4 } });
    const avulso = comQuantidade(item, 25, barrinha);
    expect(avulso.quantidade).toBe(25);
    expect('embalagem' in avulso).toBe(false);
    // Sem o cadastro, usa a capacidade implícita do lançamento (24 / 3 = 8).
    expect('embalagem' in comQuantidade(item, 20)).toBe(false);
    expect(comQuantidade(item, 16).embalagem).toEqual({ tipo: 'G', caixas: 2 });
  });

  it('troca a forma de lançar: caixas arredondam para cima; Unidades mantém a quantidade', () => {
    const item = { ...itemDeProduto(barrinha), quantidade: 10 };
    expect(trocarModo(item, barrinha, 'G')).toMatchObject({ quantidade: 16, embalagem: { tipo: 'G', caixas: 2 } });
    expect(trocarModo(item, barrinha, 'P')).toMatchObject({ quantidade: 12, embalagem: { tipo: 'P', caixas: 3 } });
    const unidades = trocarModo(comCaixas(item, barrinha, 'G', 3), barrinha, 'U');
    expect(unidades.quantidade).toBe(24);
    expect('embalagem' in unidades).toBe(false);
    expect(trocarModo({ ...item, quantidade: 1000 }, barrinha, 'G')).toMatchObject({ quantidade: 1000, embalagem: { caixas: 125 } });
    expect('embalagem' in trocarModo(itemDeProduto(geleia), geleia, 'P')).toBe(false);
  });

  it('schema é retrocompatível: itens sem embalagem continuam válidos e a embalagem é conferida', () => {
    const antigo = { ...itemDeProduto(barrinha, 5) } as Partial<ItemPedido>;
    delete antigo.embalagem;
    expect(itemSchema.safeParse(antigo).success).toBe(true);
    const pedido = { ...novoPedido(), itens: [antigo as ItemPedido] };
    expect(pedidoSchema.parse(pedido).itens[0]).not.toHaveProperty('embalagem');
    expect(itemSchema.parse(comCaixas(itemDeProduto(barrinha), barrinha, 'G', 3)).embalagem).toEqual({ tipo: 'G', caixas: 3 });
    expect(itemSchema.safeParse({ ...antigo, embalagem: { tipo: 'GEL', caixas: 1 } }).success).toBe(false);
    expect(itemSchema.safeParse({ ...antigo, embalagem: { tipo: 'G', caixas: 0 } }).success).toBe(false);
    expect(itemSchema.safeParse({ ...antigo, quantidade: 1001 }).success).toBe(false);
  });

  it('não muda preço nem totais: a quantidade em unidades continua a fonte da verdade', () => {
    const emCaixas = { ...novoPedido(), itens: [comCaixas(itemDeProduto(barrinha), barrinha, 'G', 3)] };
    const avulso = { ...novoPedido(), itens: [itemDeProduto(barrinha, 24)] };
    expect(calcularPedido(emCaixas)).toEqual(calcularPedido(avulso));
  });

  it('servidor descarta embalagem incoerente com o cadastro e mantém a coerente', () => {
    const certo = comCaixas(itemDeProduto(barrinha), barrinha, 'G', 3);
    const errado: ItemPedido = { ...certo, quantidade: 20 };
    expect(conferirEmbalagem(certo, barrinha)).toBe(certo);
    expect(conferirEmbalagem(errado, barrinha)).not.toHaveProperty('embalagem');
    expect(conferirEmbalagem({ ...certo, brinde: true })).not.toHaveProperty('embalagem');
    const doc = prepararDocumento({ ...novoPedido(), itens: [certo, { ...errado, id: 'x' }] }, 'vendedor', CATALOGO, [], [313], null);
    expect(doc.itens[0]?.embalagem).toEqual({ tipo: 'G', caixas: 3 });
    expect(doc.itens[1]).not.toHaveProperty('embalagem');
    expect(doc.itens[1]?.quantidade).toBe(20);
  });

  it('proposta, mensagem e histórico mostram "24 displays (3 caixas G)"', () => {
    const item = comCaixas(itemDeProduto(barrinha), barrinha, 'G', 3);
    const pedido = { ...novoPedido(), itens: [item] };
    const linhas = linhasProposta({ numero: '1', versao: 1, cliente: 'Cliente Sintético', pedido });
    expect(linhas.some((l) => l.startsWith('24 displays (3 caixas G) × Barrinha Banana e Cacau'))).toBe(true);
    expect(linhasTabelaProposta(pedido)[0]?.[1]).toContain('· 3 caixas G');
    expect(linhasTabelaProposta(pedido)[0]?.[2]).toBe('24');
    const sem = { ...novoPedido(), itens: [itemDeProduto(barrinha, 24)] };
    expect(linhasProposta({ numero: '1', versao: 1, cliente: 'Cliente Sintético', pedido: sem }).some((l) => l.startsWith('24 × Barrinha'))).toBe(true);
    const antes = { ...pedido, itens: [{ ...itemDeProduto(barrinha, 24), id: item.id }] };
    expect(compararVersoes(antes, pedido)).toContainEqual({ campo: 'Barrinha Banana e Cacau · lançado em', antes: 'unidades', depois: '3 caixas G' });
  });
});
