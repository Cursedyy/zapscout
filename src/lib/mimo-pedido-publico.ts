/** Regras e contas da página pública em que o próprio lead monta o pedido (sem acesso a custos). */
export const PEDIDO_MINIMO_LINK = 150000; // centavos
export const QTD_MAXIMA_LINK = 1000;

export type ItemCatalogoLink = {
  codigo: string;
  nome: string;
  unidade: string;
  preco: number;
  categoria: string;
};
export type KitLink = {
  id: string;
  nome: string;
  itens: Array<{ codigo: string; quantidade: number }>;
};
export type Quantidades = Record<string, number>;

export const reais = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const limitarQtd = (n: number) =>
  Number.isFinite(n) ? Math.max(0, Math.min(QTD_MAXIMA_LINK, Math.trunc(n))) : 0;

/** Agrupa mantendo a ordem do catálogo; produtos sem categoria vão para "Outros". */
export function agruparPorCategoria(catalogo: ItemCatalogoLink[]) {
  const grupos = new Map<string, ItemCatalogoLink[]>();
  for (const p of catalogo) {
    const nome = p.categoria.trim() || "Outros";
    grupos.set(nome, [...(grupos.get(nome) ?? []), p]);
  }
  return [...grupos].map(([categoria, itens]) => ({ categoria, itens }));
}

export function resumoPedido(catalogo: ItemCatalogoLink[], qtd: Quantidades) {
  const itens = catalogo
    .map((p) => ({ ...p, quantidade: limitarQtd(qtd[p.codigo] ?? 0) }))
    .filter((p) => p.quantidade > 0)
    .map((p) => ({ ...p, subtotal: p.quantidade * p.preco }));
  const total = itens.reduce((s, p) => s + p.subtotal, 0);
  const unidades = itens.reduce((s, p) => s + p.quantidade, 0);
  const falta = Math.max(0, PEDIDO_MINIMO_LINK - total);
  return {
    itens,
    total,
    unidades,
    falta,
    atingiuMinimo: falta === 0,
    progresso: Math.min(1, total / PEDIDO_MINIMO_LINK),
  };
}

/** Quantidades de um kit, só com produtos que estão à venda no link. */
export function quantidadesDoKit(kit: KitLink, catalogo: ItemCatalogoLink[]): Quantidades {
  const validos = new Set(catalogo.map((p) => p.codigo));
  const qtd: Quantidades = {};
  for (const i of kit.itens)
    if (validos.has(i.codigo) && i.quantidade > 0) qtd[i.codigo] = limitarQtd(i.quantidade);
  return qtd;
}

/** Só mantém quantidades válidas de produtos que ainda estão no catálogo (ex.: rascunho salvo no celular). */
export function limparQuantidades(bruto: unknown, catalogo: ItemCatalogoLink[]): Quantidades {
  if (!bruto || typeof bruto !== "object") return {};
  const validos = new Set(catalogo.map((p) => p.codigo));
  const qtd: Quantidades = {};
  for (const [codigo, v] of Object.entries(bruto as Record<string, unknown>)) {
    const n = limitarQtd(Number(v));
    if (validos.has(codigo) && n > 0) qtd[codigo] = n;
  }
  return qtd;
}

/** Envia só o que tem quantidade, para o servidor validar o mínimo com os preços do banco. */
export const quantidadesParaEnvio = (qtd: Quantidades) =>
  Object.fromEntries(
    Object.entries(qtd)
      .map(([c, n]) => [c, limitarQtd(n)])
      .filter(([, n]) => (n as number) > 0),
  ) as Quantidades;
