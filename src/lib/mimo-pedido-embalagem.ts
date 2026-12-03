import type { ItemPedido, Produto } from '@/lib/mimo-pedido';

/** Lançamento de itens em caixas P/G do catálogo (caixaP/caixaG). Só muda a forma de digitar e exibir:
 * a quantidade em unidades de venda segue como fonte da verdade de preço, frete, volumes e Omie. */
export type TipoEmbalagem = 'P' | 'G';
export type Embalagem = NonNullable<ItemPedido['embalagem']>;
export type ModoLancamento = 'U' | TipoEmbalagem;
export const QUANTIDADE_MAXIMA = 1000;

type Capacidades = Pick<Produto, 'caixaP' | 'caixaG'>;

/** Capacidade da caixa no cadastro do produto; 0 quando o produto não tem essa caixa. */
export function capacidadeCaixa(produto: Capacidades | null | undefined, tipo: TipoEmbalagem): number {
  const n = tipo === 'P' ? produto?.caixaP : produto?.caixaG;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0;
}

/** Caixas que o vendedor pode escolher para o produto (esconde as sem capacidade). */
export function caixasDisponiveis(produto: Capacidades | null | undefined): TipoEmbalagem[] {
  return (['P', 'G'] as const).filter((t) => capacidadeCaixa(produto, t) > 0);
}

/** Maior número de caixas que cabe no limite de 1000 unidades por linha. */
export function maximoCaixas(produto: Capacidades | null | undefined, tipo: TipoEmbalagem): number {
  const cap = capacidadeCaixa(produto, tipo);
  return cap ? Math.floor(QUANTIDADE_MAXIMA / cap) : 0;
}

/** Caixas → unidades de venda. Erro quando o produto não tem a caixa ou o total passa de 1000. */
export function caixasParaUnidades(produto: Capacidades | null | undefined, tipo: TipoEmbalagem, caixas: number): number {
  const cap = capacidadeCaixa(produto, tipo);
  if (!cap) throw new Error(`Produto sem capacidade cadastrada para a caixa ${tipo}.`);
  if (!Number.isInteger(caixas) || caixas < 1) throw new Error('Informe um número inteiro de caixas.');
  const quantidade = caixas * cap;
  if (quantidade > QUANTIDADE_MAXIMA)
    throw new Error(`Máximo de ${maximoCaixas(produto, tipo)} caixas ${tipo} (${QUANTIDADE_MAXIMA} unidades por linha).`);
  return quantidade;
}

/** Remove a embalagem do item (volta para Unidades) sem deixar a chave com undefined. */
export function semEmbalagem<T extends { embalagem?: Embalagem | undefined }>(item: T): Omit<T, 'embalagem'> {
  const { embalagem: _descartada, ...resto } = item;
  return resto;
}

/** Nova quantidade em unidades: mantém a embalagem só se a quantidade ainda fecha caixas inteiras; senão volta para Unidades. */
export function comQuantidade(item: ItemPedido, quantidade: number, produto?: Capacidades | null): ItemPedido {
  const atualizado = { ...item, quantidade };
  if (!item.embalagem) return atualizado;
  const cap = produto ? capacidadeCaixa(produto, item.embalagem.tipo) : item.quantidade / item.embalagem.caixas;
  if (!Number.isInteger(cap) || cap < 1 || quantidade % cap !== 0) return semEmbalagem(atualizado);
  return { ...atualizado, embalagem: { tipo: item.embalagem.tipo, caixas: quantidade / cap } };
}

/** Lança o item em N caixas do tipo escolhido (quantidade = N × capacidade). */
export function comCaixas(item: ItemPedido, produto: Capacidades | null | undefined, tipo: TipoEmbalagem, caixas: number): ItemPedido {
  return { ...item, quantidade: caixasParaUnidades(produto, tipo, caixas), embalagem: { tipo, caixas } };
}

/** Troca a forma de lançar um item já no pedido. Para caixas, arredonda para cima até fechar caixas inteiras (respeitando 1000). */
export function trocarModo(item: ItemPedido, produto: Capacidades | null | undefined, modo: ModoLancamento): ItemPedido {
  if (modo === 'U') return semEmbalagem(item);
  const cap = capacidadeCaixa(produto, modo);
  if (!cap) return semEmbalagem(item);
  const caixas = Math.max(1, Math.min(Math.ceil(item.quantidade / cap), maximoCaixas(produto, modo)));
  return comCaixas(item, produto, modo, caixas);
}

/** Mantém a embalagem só quando é coerente: quantidade = caixas × capacidade (com o produto) ou ao menos múltipla das caixas. Brindes não usam caixas. */
export function conferirEmbalagem<T extends ItemPedido>(item: T, produto?: Capacidades | null): T {
  const e = item.embalagem;
  if (!e) return item;
  const coerente = !item.brinde && (produto
    ? capacidadeCaixa(produto, e.tipo) * e.caixas === item.quantidade
    : item.quantidade % e.caixas === 0);
  return coerente ? item : (semEmbalagem(item) as T);
}

/** "display"/"displays" para itens vendidos em display; "unidade"/"unidades" para os demais. */
export function rotuloUnidades(item: Pick<ItemPedido, 'unidade'>, n: number): string {
  const display = /^display\b/i.test(item.unidade.trim());
  if (display) return n === 1 ? 'display' : 'displays';
  return n === 1 ? 'unidade' : 'unidades';
}

/** "3 caixas G" / "1 caixa P". */
export function textoCaixas(e: Embalagem): string {
  return `${e.caixas} ${e.caixas === 1 ? 'caixa' : 'caixas'} ${e.tipo}`;
}

/** Conversão mostrada na tela: "3 caixas G = 24 displays". */
export function textoConversao(item: Pick<ItemPedido, 'unidade'>, e: Embalagem, quantidade: number): string {
  return `${textoCaixas(e)} = ${quantidade} ${rotuloUnidades(item, quantidade)}`;
}

/** Quantidade para documentos: "24 displays (3 caixas G)" quando lançada em caixas; senão só o número. */
export function textoQuantidade(item: Pick<ItemPedido, 'quantidade' | 'unidade' | 'embalagem'>): string {
  if (!item.embalagem) return String(item.quantidade);
  return `${item.quantidade} ${rotuloUnidades(item, item.quantidade)} (${textoCaixas(item.embalagem)})`;
}
