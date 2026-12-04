import { beforeEach, describe, expect, it, vi } from "vitest";
import { agregarVendasEcommerce, normalizarPedidosNuvem, normalizarPedidosShopify } from "./mimo-vendas-ecommerce";
import { configShopify, limparCacheShopify, listarPedidosShopify } from "./mimo-shopify.server";

const pedido = (id: string, extra: Record<string, unknown> = {}) => ({
  id: `gid://shopify/Order/${id}`, name: `#${id}`, createdAt: "2026-12-02T15:00:00Z", test: false, cancelledAt: null,
  displayFinancialStatus: "PAID", currentSubtotalPriceSet: { shopMoney: { amount: "59.9", currencyCode: "BRL" } }, ...extra,
});
const resposta = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("e-commerce: normalização", () => {
  it("Shopify conta só pago/reembolso parcial, não cancelado, não teste, em BRL, pelo subtotal em centavos", () => {
    const r = normalizarPedidosShopify([
      pedido("1"),
      pedido("2", { displayFinancialStatus: "PARTIALLY_REFUNDED", currentSubtotalPriceSet: { shopMoney: { amount: "100.05", currencyCode: "BRL" } } }),
      pedido("3", { displayFinancialStatus: "PENDING" }),
      pedido("4", { cancelledAt: "2026-12-02T16:00:00Z" }),
      pedido("5", { test: true }),
      pedido("6", { currentSubtotalPriceSet: { shopMoney: { amount: "10.00", currencyCode: "USD" } } }),
      { id: "x" },
    ]);
    expect(r.pedidos.map((p) => [p.numero, p.valor])).toEqual([["#1", 5990], ["#2", 10005]]);
    expect(r.ignorados).toEqual({ teste: 1, cancelados: 1, naoPagos: 1, outraMoeda: 1, invalidos: 1 });
  });

  it("Nuvem Shop conta pagos e reembolso parcial, fora cancelados e sem data", () => {
    const base = { numero: "10", status: "open", pagamento: "paid", total: 12000, moeda: "BRL", origem_created_at: "2026-11-20T12:00:00Z" };
    const r = normalizarPedidosNuvem([
      { ...base, pedido_id: "1" },
      { ...base, pedido_id: "2", pagamento: "partially_refunded" },
      { ...base, pedido_id: "3", pagamento: "pending" },
      { ...base, pedido_id: "4", status: "cancelled" },
      { ...base, pedido_id: "5", origem_created_at: null },
    ]);
    expect(r.pedidos.map((p) => p.id)).toEqual(["1", "2"]);
    expect(r.ignorados).toMatchObject({ naoPagos: 1, cancelados: 1, invalidos: 1 });
  });

  it("agrega por mês de São Paulo e por loja, sem repetir pedido", () => {
    const r = agregarVendasEcommerce([
      { origem: "shopify", id: "1", numero: "#1", criadoEm: "2026-12-01T02:00:00Z", valor: 100 }, // 30/11 em SP
      { origem: "shopify", id: "2", numero: "#2", criadoEm: "2026-12-02T12:00:00Z", valor: 200 },
      { origem: "shopify", id: "2", numero: "#2", criadoEm: "2026-12-02T12:00:00Z", valor: 200 },
      { origem: "nuvemshop", id: "2", numero: "#2", criadoEm: "2026-12-01T12:00:00Z", valor: 50 },
    ], "2026-11-01", "2026-12-31");
    expect(r.meses).toEqual([
      { mes: "2026-11", canal: "ecommerce", pedidos: 1, valor: 100 },
      { mes: "2026-12", canal: "ecommerce", pedidos: 2, valor: 250 },
    ]);
    expect(r.clientes.map(([k, c]) => [k, c.cliente, c.pedidos])).toEqual([
      ["2026-11|ecommerce|loja:shopify", "Loja Shopify", 1],
      ["2026-12|ecommerce|loja:shopify", "Loja Shopify", 1],
      ["2026-12|ecommerce|loja:nuvemshop", "Loja Nuvem Shop (histórico)", 1],
    ]);
  });
});

describe("e-commerce: API da Shopify", () => {
  beforeEach(() => limparCacheShopify());

  it("configura por token antigo ou por Client ID/Secret, e recusa loja que não é myshopify", () => {
    expect(configShopify({ MIMO_SHOPIFY_LOJA: "Loja-X.myshopify.com", MIMO_SHOPIFY_TOKEN: "shpat_1234567890" })).toEqual({ loja: "loja-x.myshopify.com", modo: "token", token: "shpat_1234567890" }); // gitleaks:allow (token falso de teste)
    expect(configShopify({ MIMO_SHOPIFY_LOJA: "loja-x.myshopify.com", MIMO_SHOPIFY_CLIENT_ID: "id", MIMO_SHOPIFY_CLIENT_SECRET: "seg" })?.modo).toBe("cliente");
    expect(configShopify({ MIMO_SHOPIFY_LOJA: "evil.com", MIMO_SHOPIFY_TOKEN: "shpat_1234567890" })).toBeNull(); // gitleaks:allow (token falso de teste)
    expect(configShopify({ MIMO_SHOPIFY_LOJA: "loja-x.myshopify.com" })).toBeNull();
  });

  it("pega o token por client credentials uma vez, pagina os pedidos e filtra pelo período de São Paulo", async () => {
    const fetcher = vi.fn().mockImplementation(async (url: string, init: RequestInit) => {
      expect(init.redirect).toBe("manual");
      if (url.endsWith("/admin/oauth/access_token")) {
        expect(String(init.body)).toContain("grant_type=client_credentials");
        return resposta({ access_token: "tok_123456789", scope: "read_orders", expires_in: 86399 }); // gitleaks:allow (token falso de teste)
      }
      expect(url).toBe("https://loja-x.myshopify.com/admin/api/2026-04/graphql.json");
      expect((init.headers as Record<string, string>)["X-Shopify-Access-Token"]).toBe("tok_123456789");
      const vars = JSON.parse(String(init.body)).variables;
      expect(vars.q).toBe("created_at:>='2026-12-01T03:00:00.000Z' AND created_at:<='2026-12-05T02:59:59.000Z'");
      return vars.after
        ? resposta({ data: { orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [pedido("2")] } } })
        : resposta({ data: { orders: { pageInfo: { hasNextPage: true, endCursor: "c1" }, nodes: [pedido("1")] } } });
    });
    const cfg = configShopify({ MIMO_SHOPIFY_LOJA: "loja-x.myshopify.com", MIMO_SHOPIFY_CLIENT_ID: "id", MIMO_SHOPIFY_CLIENT_SECRET: "seg" })!;
    const nodes = await listarPedidosShopify(cfg, { inicio: "2026-12-01", fim: "2026-12-04" }, { fetcher });
    expect(nodes).toHaveLength(2);
    expect(fetcher.mock.calls.filter(([u]) => String(u).endsWith("access_token"))).toHaveLength(1);
  });

  it("traduz falta de permissão, credencial recusada e limite", async () => {
    const cfg = configShopify({ MIMO_SHOPIFY_LOJA: "loja-x.myshopify.com", MIMO_SHOPIFY_TOKEN: "shpat_1234567890" })!; // gitleaks:allow (token falso de teste)
    const p = { inicio: "2026-12-01", fim: "2026-12-04" };
    await expect(listarPedidosShopify(cfg, p, { fetcher: vi.fn().mockResolvedValue(resposta({ errors: [{ message: "Access denied", extensions: { code: "ACCESS_DENIED" } }] })) })).rejects.toThrow("read_orders");
    await expect(listarPedidosShopify(cfg, p, { fetcher: vi.fn().mockResolvedValue(resposta({}, 401)) })).rejects.toThrow("recusou a credencial");
    await expect(listarPedidosShopify(cfg, p, { fetcher: vi.fn().mockResolvedValue(resposta({}, 429)) })).rejects.toThrow("limitou");
    await expect(listarPedidosShopify(cfg, p, { fetcher: vi.fn().mockRejectedValue(new Error("rede")) })).rejects.toThrow("não respondeu");
  });
});
