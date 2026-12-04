import { z } from "zod";

/**
 * Leitura de pedidos da loja Shopify (somente leitura, Admin GraphQL API).
 * Segredos no servidor: MIMO_SHOPIFY_LOJA (xxx.myshopify.com) e, para autenticar,
 * MIMO_SHOPIFY_TOKEN (token shpat_ de app antigo criado no admin) ou
 * MIMO_SHOPIFY_CLIENT_ID + MIMO_SHOPIFY_CLIENT_SECRET (app do Dev Dashboard: o token vem do
 * client credentials grant e vale 24 h). Permissões: read_orders (e read_all_orders para mais de 60 dias).
 * Credenciais nunca vão ao navegador nem seguem redirecionamentos.
 */
export const VERSAO_API_SHOPIFY = "2026-04";
const lojaSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,99}\.myshopify\.com$/);

export type ConfigShopify =
  | { loja: string; modo: "token"; token: string }
  | { loja: string; modo: "cliente"; clientId: string; clientSecret: string };

export function configShopify(env: Record<string, string | undefined> = process.env): ConfigShopify | null {
  const loja = lojaSchema.safeParse(env.MIMO_SHOPIFY_LOJA ?? "");
  if (!loja.success) return null;
  const token = env.MIMO_SHOPIFY_TOKEN?.trim();
  if (token && token.length >= 10) return { loja: loja.data, modo: "token", token };
  const clientId = env.MIMO_SHOPIFY_CLIENT_ID?.trim(), clientSecret = env.MIMO_SHOPIFY_CLIENT_SECRET?.trim();
  if (clientId && clientSecret) return { loja: loja.data, modo: "cliente", clientId, clientSecret };
  return null;
}

export class ErroShopify extends Error {}
type Deps = { fetcher?: typeof fetch; agora?: () => number };
let cache: { chave: string; token: string; expira: number } | null = null;
/** Só para testes. */
export const limparCacheShopify = () => { cache = null; };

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
  const r = await requisitar(deps.fetcher ?? fetch, `https://${cfg.loja}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.clientId, client_secret: cfg.clientSecret }).toString(),
  });
  if (!r.ok) throw new ErroShopify(r.status === 400 || r.status === 401 || r.status === 403
    ? "A Shopify recusou o Client ID/Secret. Confira os segredos e se o app está instalado na loja (mesma organização)."
    : `A Shopify não liberou o acesso (HTTP ${r.status}).`);
  const corpo = z.object({ access_token: z.string().min(10), expires_in: z.number().optional() }).safeParse(await r.json().catch(() => null));
  if (!corpo.success) throw new ErroShopify("A Shopify respondeu o acesso num formato inesperado.");
  // Renova 10 min antes de vencer (o token dura 24 h).
  cache = { chave, token: corpo.data.access_token, expira: agora + Math.max(60, (corpo.data.expires_in ?? 86_399) - 600) * 1000 };
  return cache.token;
}

const QUERY_PEDIDOS = `query PedidosMimo($q: String!, $after: String) {
  orders(first: 250, after: $after, query: $q, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes { id name createdAt test cancelledAt displayFinancialStatus currentSubtotalPriceSet { shopMoney { amount currencyCode } } }
  }
}`;
const paginaSchema = z.object({
  data: z.object({ orders: z.object({ pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }), nodes: z.array(z.unknown()) }) }).nullish(),
  errors: z.array(z.object({ message: z.string(), extensions: z.object({ code: z.string().optional() }).passthrough().optional() })).optional(),
});
export const LIMITES_SHOPIFY = { maxPaginas: 20, orcamentoMs: 45_000 };

/** Pedidos criados no período (datas de São Paulo), todas as páginas. */
export async function listarPedidosShopify(cfg: ConfigShopify, periodo: { inicio: string; fim: string }, deps: Deps = {}) {
  const fetcher = deps.fetcher ?? fetch, agora = deps.agora ?? Date.now, inicio = agora();
  const de = new Date(`${periodo.inicio}T00:00:00-03:00`).toISOString();
  const ate = new Date(`${periodo.fim}T23:59:59-03:00`).toISOString();
  const q = `created_at:>='${de}' AND created_at:<='${ate}'`;
  const nodes: unknown[] = [];
  let after: string | null = null;
  for (let pagina = 1; ; pagina++) {
    if (pagina > LIMITES_SHOPIFY.maxPaginas) throw new ErroShopify("Há pedidos demais na Shopify para este período. Reduza o período.");
    if (agora() - inicio > LIMITES_SHOPIFY.orcamentoMs) throw new ErroShopify("A Shopify demorou demais para responder. Reduza o período.");
    const token = await tokenAcesso(cfg, deps);
    const r = await requisitar(fetcher, `https://${cfg.loja}/admin/api/${VERSAO_API_SHOPIFY}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query: QUERY_PEDIDOS, variables: { q, after } }),
    });
    if (r.status === 401 || r.status === 403) {
      cache = null;
      throw new ErroShopify("A Shopify recusou a credencial. Confira o token/app e a permissão read_orders.");
    }
    if (r.status === 429) throw new ErroShopify("A Shopify limitou as consultas. Aguarde um minuto e tente novamente.");
    if (!r.ok) throw new ErroShopify(`A Shopify respondeu com erro (HTTP ${r.status}).`);
    const corpo = paginaSchema.safeParse(await r.json().catch(() => null));
    if (!corpo.success) throw new ErroShopify("A Shopify respondeu num formato inesperado.");
    const erros = corpo.data.errors ?? [];
    if (erros.some((e) => e.extensions?.code === "THROTTLED")) throw new ErroShopify("A Shopify limitou as consultas. Aguarde um minuto e tente novamente.");
    if (erros.some((e) => e.extensions?.code === "ACCESS_DENIED")) throw new ErroShopify("O app da Shopify não tem a permissão read_orders.");
    if (erros.length || !corpo.data.data) throw new ErroShopify(`A Shopify recusou a consulta: ${erros[0]?.message.slice(0, 200) ?? "sem dados"}.`);
    const { nodes: pagina_, pageInfo } = corpo.data.data.orders;
    nodes.push(...pagina_);
    if (!pageInfo.hasNextPage || !pageInfo.endCursor) break;
    after = pageInfo.endCursor;
  }
  return nodes;
}
