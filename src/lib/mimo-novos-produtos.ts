import { z } from "zod";

export const buscaNovoProdutoSchema = z
  .object({
    produto: z
      .string()
      .trim()
      .min(2, "Digite pelo menos 2 letras.")
      .max(80, "Use no máximo 80 letras."),
  })
  .strict();

export type OfertaMercado = {
  nome: string;
  /** Preço de vitrine em reais. */
  preco: number;
  loja: string;
  nota: number | null;
  avaliacoes: number | null;
  foto: string | null;
  link: string | null;
};

const urlHttps = (valor: unknown) =>
  typeof valor === "string" && /^https:\/\//i.test(valor) ? valor : null;
const positivo = (valor: unknown) =>
  typeof valor === "number" && Number.isFinite(valor) && valor > 0 ? valor : null;

/** Lê as ofertas do Google Shopping (SerpApi); oferta sem nome, loja ou preço é descartada. */
export function lerOfertas(resposta: unknown): OfertaMercado[] {
  const itens = (resposta as { shopping_results?: unknown } | null)?.shopping_results;
  if (!Array.isArray(itens)) return [];
  return itens.flatMap((item: Record<string, unknown> | null) => {
    const preco = positivo(item?.extracted_price);
    if (
      !item ||
      preco === null ||
      typeof item.title !== "string" ||
      typeof item.source !== "string"
    )
      return [];
    return [
      {
        nome: item.title,
        preco,
        loja: item.source,
        nota: positivo(item.rating),
        avaliacoes: positivo(item.reviews),
        foto: urlHttps(item.thumbnail),
        link: urlHttps(item.product_link) ?? urlHttps(item.link),
      },
    ];
  });
}

export function resumirOfertas(ofertas: OfertaMercado[]) {
  if (ofertas.length === 0) return null;
  const precos = ofertas.map((o) => o.preco).sort((a, b) => a - b);
  const meio = Math.floor(precos.length / 2);
  const porLoja = new Map<string, number>();
  for (const { loja } of ofertas) porLoja.set(loja, (porLoja.get(loja) ?? 0) + 1);
  return {
    menor: precos[0],
    mediano: precos.length % 2 ? precos[meio] : (precos[meio - 1] + precos[meio]) / 2,
    maior: precos[precos.length - 1],
    lojas: [...porLoja]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([nome, quantidade]) => ({ nome, quantidade })),
  };
}
