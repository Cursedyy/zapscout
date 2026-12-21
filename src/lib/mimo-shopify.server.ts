import { z } from "zod";
import {
  linkCarrinhoSeguro,
  type CarrinhoRegistro,
  type PedidoNuvemRegistro,
} from "./mimo-carrinhos";

/**
 * Leitura de pedidos da loja Shopify (somente leitura, Admin GraphQL API).
 * Segredos no servidor: MIMO_SHOPIFY_LOJA (xxx.myshopify.com) e, para autenticar,
 * MIMO_SHOPIFY_TOKEN (token shpat_ de app antigo criado no admin) ou
 * MIMO_SHOPIFY_CLIENT_ID + MIMO_SHOPIFY_CLIENT_SECRET (app do Dev Dashboard: o token vem do
 * client credentials grant e vale 24 h). Permissões: read_orders (e read_all_orders para mais de 60 dias).
 * Credenciais nunca vão ao navegador nem seguem redirecionamentos.
 */
export const VERSAO_API_SHOPIFY = "2026-04";
const lojaSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{0,99}\.myshopify\.com$/);

export type ConfigShopify =
  | { loja: string; modo: "token"; token: string }
  | { loja: string; modo: "cliente"; clientId: string; clientSecret: string };

export function configShopify(
  env: Record<string, string | undefined> = process.env,
): ConfigShopify | null {
  const loja = lojaSchema.safeParse(env.MIMO_SHOPIFY_LOJA ?? "");
  if (!loja.success) return null;
  const token = env.MIMO_SHOPIFY_TOKEN?.trim();
  if (token && token.length >= 10) return { loja: loja.data, modo: "token", token };
  const clientId = env.MIMO_SHOPIFY_CLIENT_ID?.trim(),
    clientSecret = env.MIMO_SHOPIFY_CLIENT_SECRET?.trim();
  if (clientId && clientSecret) return { loja: loja.data, modo: "cliente", clientId, clientSecret };
  return null;
}

export class ErroShopify extends Error {}
type Deps = { fetcher?: typeof fetch; agora?: () => number };
let cache: { chave: string; token: string; expira: number } | null = null;
/** Só para testes. */
export const limparCacheShopify = () => {
  cache = null;
  cacheLoja = null;
};

async function requisitar(fetcher: typeof fetch, url: string, init: RequestInit) {
  try {
    // Cloudflare Workers recusa redirect "error" antes da rede; "manual" nunca segue o redirecionamento.
    return await fetcher(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new ErroShopify("A Shopify não respondeu. Tente novamente em instantes.");
  }
}

async function tokenAcesso(cfg: ConfigShopify, deps: Deps) {
  if (cfg.modo === "token") return cfg.token;
  const agora = (deps.agora ?? Date.now)();
  const chave = `${cfg.loja}|${cfg.clientId}`;
  if (cache && cache.chave === chave && cache.expira > agora) return cache.token;
  const r = await requisitar(
    deps.fetcher ?? fetch,
    `https://${cfg.loja}/admin/oauth/access_token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
      }).toString(),
    },
  );
  if (!r.ok)
    throw new ErroShopify(
      r.status === 400 || r.status === 401 || r.status === 403
        ? "A Shopify recusou o Client ID/Secret. Confira os segredos e se o app está instalado na loja (mesma organização)."
        : `A Shopify não liberou o acesso (HTTP ${r.status}).`,
    );
  const corpo = z
    .object({ access_token: z.string().min(10), expires_in: z.number().optional() })
    .safeParse(await r.json().catch(() => null));
  if (!corpo.success) throw new ErroShopify("A Shopify respondeu o acesso num formato inesperado.");
  // Renova 10 min antes de vencer (o token dura 24 h).
  cache = {
    chave,
    token: corpo.data.access_token,
    expira: agora + Math.max(60, (corpo.data.expires_in ?? 86_399) - 600) * 1000,
  };
  return cache.token;
}

const QUERY_PEDIDOS = `query PedidosMimo($q: String!, $after: String) {
  orders(first: 250, after: $after, query: $q, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes { id name createdAt test cancelledAt displayFinancialStatus currentSubtotalPriceSet { shopMoney { amount currencyCode } } }
  }
}`;
const conexaoSchema = z.object({
  pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
  nodes: z.array(z.unknown()),
});
const paginaSchema = z.object({
  data: z.record(z.string(), z.unknown()).nullish(),
  errors: z
    .array(
      z.object({
        message: z.string(),
        extensions: z.object({ code: z.string().optional() }).passthrough().optional(),
      }),
    )
    .optional(),
});
export const LIMITES_SHOPIFY = { maxPaginas: 20, orcamentoMs: 45_000 };

/** Todas as páginas de uma conexão GraphQL (`campo`), com os mesmos limites e mensagens de erro. */
async function lerConexaoShopify(
  cfg: ConfigShopify,
  deps: Deps,
  query: string,
  variaveis: Record<string, unknown>,
  campo: string,
  negado: string,
  umaPagina = false,
) {
  const fetcher = deps.fetcher ?? fetch,
    agora = deps.agora ?? Date.now,
    inicio = agora();
  const nodes: unknown[] = [];
  let after: string | null = null,
    extra: Record<string, unknown> = {};
  for (let pagina = 1; ; pagina++) {
    if (pagina > LIMITES_SHOPIFY.maxPaginas)
      throw new ErroShopify("Há registros demais na Shopify para este período. Reduza o período.");
    if (agora() - inicio > LIMITES_SHOPIFY.orcamentoMs)
      throw new ErroShopify("A Shopify demorou demais para responder. Reduza o período.");
    const token = await tokenAcesso(cfg, deps);
    const r = await requisitar(
      fetcher,
      `https://${cfg.loja}/admin/api/${VERSAO_API_SHOPIFY}/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Shopify-Access-Token": token,
        },
        body: JSON.stringify({ query, variables: { ...variaveis, after } }),
      },
    );
    if (r.status === 401 || r.status === 403) {
      cache = null;
      throw new ErroShopify(
        "A Shopify recusou a credencial. Confira o token/app e a permissão read_orders.",
      );
    }
    if (r.status === 429)
      throw new ErroShopify("A Shopify limitou as consultas. Aguarde um minuto e tente novamente.");
    if (!r.ok) throw new ErroShopify(`A Shopify respondeu com erro (HTTP ${r.status}).`);
    const corpo = paginaSchema.safeParse(await r.json().catch(() => null));
    if (!corpo.success) throw new ErroShopify("A Shopify respondeu num formato inesperado.");
    const erros = corpo.data.errors ?? [];
    if (erros.some((e) => e.extensions?.code === "THROTTLED"))
      throw new ErroShopify("A Shopify limitou as consultas. Aguarde um minuto e tente novamente.");
    if (erros.some((e) => e.extensions?.code === "ACCESS_DENIED")) throw new ErroShopify(negado);
    if (erros.length || !corpo.data.data)
      throw new ErroShopify(
        `A Shopify recusou a consulta: ${erros[0]?.message.slice(0, 200) ?? "sem dados"}.`,
      );
    const conexao = conexaoSchema.safeParse(corpo.data.data[campo]);
    if (!conexao.success) throw new ErroShopify("A Shopify respondeu num formato inesperado.");
    extra = corpo.data.data;
    nodes.push(...conexao.data.nodes);
    if (umaPagina || !conexao.data.pageInfo.hasNextPage || !conexao.data.pageInfo.endCursor) break;
    after = conexao.data.pageInfo.endCursor;
  }
  return { nodes, extra };
}

/** Pedidos criados no período (datas de São Paulo), todas as páginas. */
export async function listarPedidosShopify(
  cfg: ConfigShopify,
  periodo: { inicio: string; fim: string },
  deps: Deps = {},
) {
  const de = new Date(`${periodo.inicio}T00:00:00-03:00`).toISOString();
  const ate = new Date(`${periodo.fim}T23:59:59-03:00`).toISOString();
  const q = `created_at:>='${de}' AND created_at:<='${ate}'`;
  return (
    await lerConexaoShopify(
      cfg,
      deps,
      QUERY_PEDIDOS,
      { q },
      "orders",
      "O app da Shopify não tem a permissão read_orders.",
    )
  ).nodes;
}

// ---- Carrinhos abandonados (recuperação) ----

const QUERY_CARRINHOS = `query CarrinhosMimo($q: String!, $after: String) {
  shop { id myshopifyDomain primaryDomain { host } }
  abandonedCheckouts(first: 100, after: $after, query: $q) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id createdAt updatedAt completedAt abandonedCheckoutUrl
      totalPriceSet { shopMoney { amount currencyCode } }
      customer { firstName lastName defaultEmailAddress { emailAddress } defaultPhoneNumber { phoneNumber } }
      shippingAddress { name phone }
      billingAddress { name phone }
      lineItems(first: 50) { nodes { title quantity } }
    }
  }
}`;
const NEGADO_CARRINHOS =
  "A Shopify não liberou os carrinhos. No app da loja, confira a permissão read_orders e o acesso aos dados protegidos do cliente (nome, e-mail, telefone e endereço).";
const gidNumero = (prefixo: string) =>
  z
    .string()
    .regex(new RegExp(`^gid://shopify/${prefixo}/[1-9]\\d{0,18}$`))
    .transform((v) => v.split("/").pop()!);
const textoShopify = z
  .string()
  .max(300)
  .nullish()
  .transform((v) => v?.trim() ?? "");
const dataShopify = z
  .string()
  .refine((v) => Number.isFinite(Date.parse(v)))
  .transform((v) => new Date(v).toISOString());
const enderecoShopify = z.object({ name: textoShopify, phone: textoShopify }).nullish();
const lojaShopifySchema = z.object({
  id: gidNumero("Shop"),
  myshopifyDomain: z.string().toLowerCase(),
  primaryDomain: z.object({ host: z.string().toLowerCase() }).nullish(),
});
const carrinhoShopifySchema = z.object({
  id: z.string().regex(/^gid:\/\/shopify\/AbandonedCheckout\/[1-9]\d{0,18}$/),
  createdAt: dataShopify,
  updatedAt: dataShopify,
  completedAt: dataShopify.nullish(),
  abandonedCheckoutUrl: z.string().nullish(),
  totalPriceSet: z.object({
    shopMoney: z.object({ amount: z.string(), currencyCode: z.string().regex(/^[A-Z]{3}$/) }),
  }),
  customer: z
    .object({
      firstName: textoShopify,
      lastName: textoShopify,
      defaultEmailAddress: z.object({ emailAddress: textoShopify }).nullish(),
      defaultPhoneNumber: z.object({ phoneNumber: textoShopify }).nullish(),
    })
    .nullish(),
  shippingAddress: enderecoShopify,
  billingAddress: enderecoShopify,
  lineItems: z.object({
    nodes: z
      .array(
        z.object({
          title: z.string().max(300),
          quantity: z.number().int().positive().max(1000000),
        }),
      )
      .max(1000),
  }),
});

async function sha256Hex(texto: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(hash)].map((v) => v.toString(16).padStart(2, "0")).join("");
}
/** Valor "123.4" / "123.45" da Shopify em centavos. */
function centavosShopify(valor: string) {
  const [reais, cent = ""] = z
    .string()
    .regex(/^\d{1,12}(\.\d{1,4})?$/)
    .parse(valor)
    .split(".");
  const total = Number(reais) * 100 + Math.round(Number(`0.${cent || "0"}`) * 100);
  if (!Number.isSafeInteger(total)) throw Error("Valor monetário inválido.");
  return total;
}

export type LojaShopify = { loja: string; hosts: string[] };
function lojaDe(shop: unknown): LojaShopify {
  const s = lojaShopifySchema.parse(shop);
  return {
    loja: s.id,
    hosts: [...new Set([s.myshopifyDomain, s.primaryDomain?.host].filter((h): h is string => !!h))],
  };
}
/** Converte um checkout abandonado para o registro comum da recuperação (mesmas regras da Nuvem). */
export async function normalizarCarrinhoShopify(raw: unknown, loja: LojaShopify) {
  const c = carrinhoShopifySchema.parse(raw);
  const checkoutId = c.id.split("/").pop()!;
  const tokenHash = await sha256Hex(`shopify:${c.id}`);
  const nome =
    [c.customer?.firstName, c.customer?.lastName].filter(Boolean).join(" ") ||
    c.shippingAddress?.name ||
    c.billingAddress?.name ||
    "";
  const email = z
    .string()
    .email()
    .safeParse(c.customer?.defaultEmailAddress?.emailAddress ?? "");
  const telefone =
    [c.customer?.defaultPhoneNumber?.phoneNumber, c.shippingAddress?.phone, c.billingAddress?.phone]
      .map((t) => (t ?? "").replace(/[^\d+]/g, ""))
      .find((t) => /^\+?[1-9]\d{9,14}$/.test(t)) ?? "";
  const total = centavosShopify(c.totalPriceSet.shopMoney.amount);
  const moeda = c.totalPriceSet.shopMoney.currencyCode;
  const carrinho: CarrinhoRegistro = {
    checkout_id: checkoutId,
    token_hash: tokenHash,
    nome: nome.slice(0, 300),
    email: email.success ? email.data : "",
    telefone,
    total,
    moeda,
    url: linkCarrinhoSeguro(c.abandonedCheckoutUrl, loja.hosts),
    origem_created_at: c.createdAt,
    origem_updated_at: c.updatedAt,
    itens: c.lineItems.nodes.map((i) => ({ nome: i.title, quantidade: i.quantity })),
  };
  // A Shopify não liga o checkout ao pedido: concluído = compra do mesmo checkout (status de pagamento desconhecido).
  // "pending" nunca soma como venda em Vendas por canal (normalizarPedidosNuvem só conta pagos): sem venda em dobro.
  const pedido: PedidoNuvemRegistro | null = c.completedAt
    ? {
        pedido_id: checkoutId,
        numero: checkoutId,
        token_hash: tokenHash,
        status: "open",
        pagamento: "pending",
        total,
        moeda,
        origem_created_at: c.completedAt,
        origem_updated_at: c.updatedAt,
      }
    : null;
  return { carrinho, pedido };
}

/** Checkouts abandonados atualizados nos últimos 30 dias (a fila não usa mais antigos). */
export async function coletarCarrinhosShopify(cfg: ConfigShopify, deps: Deps = {}) {
  const desde = new Date((deps.agora ?? Date.now)() - 30 * 86_400_000).toISOString();
  const { nodes, extra } = await lerConexaoShopify(
    cfg,
    deps,
    QUERY_CARRINHOS,
    { q: `updated_at:>='${desde}'` },
    "abandonedCheckouts",
    NEGADO_CARRINHOS,
  );
  if (nodes.length > 10000)
    throw new ErroShopify("Volume de carrinhos excedeu esta etapa. Nada foi gravado.");
  try {
    const loja = lojaDe(extra.shop);
    const lidos = await Promise.all(nodes.map((n) => normalizarCarrinhoShopify(n, loja)));
    return {
      ...loja,
      carrinhos: lidos.map((l) => l.carrinho),
      pedidos: lidos.flatMap((l) => (l.pedido ? [l.pedido] : [])),
    };
  } catch {
    throw new ErroShopify(
      "Dados inconsistentes recebidos da Shopify. Nenhuma sincronização foi gravada.",
    );
  }
}

/** Releitura na hora do envio: o checkout daquele hash foi concluído? */
export async function conferirCompraShopify(
  cfg: ConfigShopify,
  tokenHash: string,
  deps: Deps = {},
) {
  if (!/^[a-f0-9]{64}$/.test(tokenHash)) throw Error("Identidade do checkout inválida.");
  const lote = await coletarCarrinhosShopify(cfg, deps);
  return lote.pedidos.some((p) => p.token_hash === tokenHash);
}

let cacheLoja: { chave: string; loja: LojaShopify } | null = null;
/** Id numérico e domínios da loja (uma consulta leve, guardada em memória). */
export async function lerLojaShopify(cfg: ConfigShopify, deps: Deps = {}): Promise<LojaShopify> {
  if (cacheLoja?.chave === cfg.loja) return cacheLoja.loja;
  const query = `query LojaMimo($after: String) { shop { id myshopifyDomain primaryDomain { host } }
    abandonedCheckouts(first: 1, after: $after) { pageInfo { hasNextPage endCursor } nodes { id } } }`;
  const { extra } = await lerConexaoShopify(
    cfg,
    deps,
    query,
    {},
    "abandonedCheckouts",
    NEGADO_CARRINHOS,
    true,
  );
  let loja: LojaShopify;
  try {
    loja = lojaDe(extra.shop);
  } catch {
    throw new ErroShopify("A Shopify respondeu num formato inesperado.");
  }
  cacheLoja = { chave: cfg.loja, loja };
  return loja;
}
