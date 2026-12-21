import type { CarrinhoRegistro, PedidoNuvemRegistro } from "./mimo-carrinhos";

/**
 * Loja de onde vêm os carrinhos da recuperação: a Shopify quando os segredos MIMO_SHOPIFY_* existem
 * (loja atual, desde 12/2026), senão a Nuvemshop (histórico). As duas gravam nas mesmas tabelas,
 * separadas pelo id da loja (migração 0104).
 */
export type LojaRecuperacao = {
  plataforma: "nuvemshop" | "shopify";
  empresa: string;
  loja: string;
  hosts: string[];
  coletar(): Promise<{ carrinhos: CarrinhoRegistro[]; pedidos: PedidoNuvemRegistro[] }>;
  conferirCompra(tokenHash: string): Promise<boolean>;
};

/** `empresa` já verificada pelo chamador (sessão MiMo ou linha de mimo_recuperacao_config). */
export async function lojaRecuperacaoMimo(
  empresa: string,
  ator: string,
): Promise<LojaRecuperacao | null> {
  const shopify = await import("./mimo-shopify.server");
  const cfg = shopify.configShopify();
  if (cfg) {
    const { loja, hosts } = await shopify.lerLojaShopify(cfg);
    return {
      plataforma: "shopify",
      empresa,
      loja,
      hosts,
      async coletar() {
        const lote = await shopify.coletarCarrinhosShopify(cfg);
        if (lote.loja !== loja) throw Error("Loja divergente na resposta da Shopify.");
        return lote;
      },
      conferirCompra: (hash) => shopify.conferirCompraShopify(cfg, hash),
    };
  }
  const { obterConfigNuvem } = await import("./mimo-nuvemshop-oauth.server");
  const nuvem = await obterConfigNuvem(empresa, ator);
  if (!nuvem || nuvem.empresa !== empresa) return null;
  const n = await import("./mimo-nuvemshop.server");
  return {
    plataforma: "nuvemshop",
    empresa,
    loja: nuvem.loja,
    hosts: nuvem.hosts,
    coletar: () => n.coletarNuvem(nuvem),
    conferirCompra: (hash) => n.conferirCompraNuvem(nuvem, hash),
  };
}
