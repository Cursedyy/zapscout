import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  coletarCarrinhosShopify,
  conferirCompraShopify,
  limparCacheShopify,
  normalizarCarrinhoShopify,
  type ConfigShopify,
} from "./mimo-shopify.server";
import { linkCarrinhoSeguro } from "./mimo-carrinhos";
import { mensagensRecuperacaoMimo } from "./mimo-carrinhos-mensagens";
import { normalizarPedidosNuvem } from "./mimo-vendas-ecommerce";
import { lojaRecuperacaoMimo } from "./mimo-loja-recuperacao.server";

// Dados sintéticos.
const loja = { loja: "26371970", hosts: ["loja-teste.myshopify.com", "loja.example.com"] };
const url =
  "https://loja.example.com/26371970/checkouts/ac/a0d29d84762155ea6ecc6c23bba3a615/recover?key=c947cbdc6ba7&locale=pt-BR";
const checkout = (extra: Record<string, unknown> = {}) => ({
  id: "gid://shopify/AbandonedCheckout/555",
  createdAt: "2026-12-20T10:00:00Z",
  updatedAt: "2026-12-20T10:05:00Z",
  completedAt: null,
  abandonedCheckoutUrl: url,
  totalPriceSet: { shopMoney: { amount: "149.9", currencyCode: "BRL" } },
  customer: {
    firstName: "Ana",
    lastName: "Teste",
    defaultEmailAddress: { emailAddress: "ana@example.com" },
    defaultPhoneNumber: null,
  },
  shippingAddress: { name: "Ana Teste", phone: "+55 (51) 99999-0000" },
  billingAddress: null,
  lineItems: { nodes: [{ title: "Barrinha", quantity: 2 }] },
  ...extra,
});
const cfg: ConfigShopify = {
  loja: "loja-teste.myshopify.com",
  modo: "token",
  token: "shpat_sintetico",
}; // gitleaks:allow (token falso de teste)
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const pagina = (nodes: unknown[]) => ({
  data: {
    shop: {
      id: "gid://shopify/Shop/26371970",
      myshopifyDomain: "loja-teste.myshopify.com",
      primaryDomain: { host: "loja.example.com" },
    },
    abandonedCheckouts: { pageInfo: { hasNextPage: false, endCursor: null }, nodes },
  },
});

beforeEach(() => limparCacheShopify());
afterEach(() => vi.unstubAllEnvs());

describe("carrinho Shopify", () => {
  it("vira o registro comum, com telefone do endereço e link de recuperação", async () => {
    const { carrinho, pedido } = await normalizarCarrinhoShopify(checkout(), loja);
    expect(carrinho).toMatchObject({
      checkout_id: "555",
      nome: "Ana Teste",
      email: "ana@example.com",
      telefone: "+5551999990000",
      total: 14990,
      moeda: "BRL",
      url,
      itens: [{ nome: "Barrinha", quantidade: 2 }],
    });
    expect(carrinho.token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(pedido).toBeNull();
  });
  it("link de outro domínio nunca sai: vai para o permanente da loja", async () => {
    const { carrinho } = await normalizarCarrinhoShopify(
      checkout({ abandonedCheckoutUrl: url.replace("loja.example.com", "golpe.example.net") }),
      loja,
    );
    expect(carrinho.url).toBe(url.replace("loja.example.com", "loja-teste.myshopify.com"));
  });
  // 22/12/2026: a loja passou a usar checkout.<site> e todos os envios travaram em silêncio.
  it("link já gravado continua valendo quando a loja troca o domínio do checkout", () => {
    const hosts = ["loja-teste.myshopify.com", "checkout.example.com"];
    const antigo = url.replace("loja.example.com", "loja-antiga.myshopify.com");
    expect(linkCarrinhoSeguro(antigo, hosts)).toBe(antigo);
    expect(mensagensRecuperacaoMimo("Ana", antigo, hosts).whatsapp).toContain(antigo);
    expect(linkCarrinhoSeguro(url, hosts)).toBe(
      url.replace("loja.example.com", "loja-teste.myshopify.com"),
    );
    for (const recusado of [
      "https://loja-antiga.myshopify.com/cart",
      antigo.replace("https:", "http:"),
      antigo.replace("https://", "https://a:b@"),
      antigo.replace(".com/", ".com:8443/"),
    ])
      expect(linkCarrinhoSeguro(recusado, hosts)).toBeNull();
  });
  it("carrinho da MiMo sai sempre no domínio do site, venha de onde vier", () => {
    const hosts = ["loja-teste.myshopify.com", "mimoessepode.myshopify.com"];
    const site = url
      .replace("loja.example.com", "checkout.mimoessepode.com.br")
      .replace("/26371970/", "/79304720570/");
    for (const host of [
      "mimoessepode.myshopify.com",
      "checkout.mimoessepode.com.br",
      "golpe.example.net",
    ]) {
      const gravado = site.replace("checkout.mimoessepode.com.br", host);
      expect(linkCarrinhoSeguro(gravado, hosts)).toBe(site);
      expect(mensagensRecuperacaoMimo("Ana", gravado, hosts).whatsapp).toContain(site);
    }
    for (const recusado of [
      site.replace("https:", "http:"),
      site.replace("https://", "https://a:b@"),
      site.replace(".br/", ".br:8443/"),
      "https://checkout.mimoessepode.com.br/79304720570/outra",
    ])
      expect(linkCarrinhoSeguro(recusado, hosts)).toBeNull();
  });
  it("concluído vira compra do mesmo checkout, que nunca soma como venda", async () => {
    const { carrinho, pedido } = await normalizarCarrinhoShopify(
      checkout({ completedAt: "2026-12-20T12:00:00Z" }),
      loja,
    );
    expect(pedido).toMatchObject({
      token_hash: carrinho.token_hash,
      pagamento: "pending",
      origem_created_at: "2026-12-20T12:00:00.000Z",
    });
    expect(
      normalizarPedidosNuvem([{ ...pedido!, origem_created_at: pedido!.origem_created_at! }])
        .pedidos,
    ).toEqual([]);
  });
});

describe("coleta na API", () => {
  it("lê a loja e os carrinhos e confere a compra pelo hash", async () => {
    const fetcher = vi.fn().mockImplementation(async () =>
      resposta(
        pagina([
          checkout(),
          checkout({
            id: "gid://shopify/AbandonedCheckout/556",
            completedAt: "2026-12-20T12:00:00Z",
          }),
        ]),
      ),
    );
    const lote = await coletarCarrinhosShopify(cfg, { fetcher });
    expect(lote.loja).toBe("26371970");
    expect(lote.carrinhos.map((c) => c.checkout_id)).toEqual(["555", "556"]);
    expect(lote.pedidos.map((p) => p.pedido_id)).toEqual(["556"]);
    expect(String(fetcher.mock.calls[0][1].body)).toContain("abandonedCheckouts");
    expect(await conferirCompraShopify(cfg, lote.pedidos[0].token_hash, { fetcher })).toBe(true);
    expect(await conferirCompraShopify(cfg, lote.carrinhos[0].token_hash, { fetcher })).toBe(false);
  });
  it("sem dados protegidos explica o que liberar no app", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        resposta({ errors: [{ message: "Access denied", extensions: { code: "ACCESS_DENIED" } }] }),
      );
    await expect(coletarCarrinhosShopify(cfg, { fetcher })).rejects.toThrow("dados protegidos");
  });
});

it("com os segredos da Shopify a recuperação usa a Shopify", async () => {
  vi.stubEnv("MIMO_SHOPIFY_LOJA", "loja-teste.myshopify.com");
  vi.stubEnv("MIMO_SHOPIFY_TOKEN", "shpat_sintetico"); // gitleaks:allow (token falso de teste)
  const fetcher = vi.fn().mockImplementation(async () => resposta(pagina([checkout()])));
  vi.stubGlobal("fetch", fetcher);
  try {
    const r = await lojaRecuperacaoMimo("empresa", "ator");
    expect(r).toMatchObject({ plataforma: "shopify", empresa: "empresa", loja: "26371970" });
    expect(r!.hosts).toContain("loja.example.com");
    expect((await r!.coletar()).carrinhos).toHaveLength(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
