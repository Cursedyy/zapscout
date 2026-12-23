import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Json } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { exigirMimo } from "./mimo-leads.server";
import { agregarVendasPorCanal, type NotaCanalOmie, type VendaCanalEntrada } from "./mimo-vendas-canal";
import type { IgnoradosLoja, PedidoLoja } from "./mimo-vendas-ecommerce";

const entrada = z.object({ inicio: z.iso.date(), fim: z.iso.date() }).superRefine((v, c) => {
  if (v.inicio > v.fim) c.addIssue({ code: "custom", message: "Período inválido." });
  if (v.fim > new Date().toISOString().slice(0, 10)) c.addIssue({ code: "custom", message: "O fim não pode estar no futuro." });
});
const documento = (v: Json) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;

export const consultarVendasPorCanal = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth]).inputValidator((v: unknown) => entrada.parse(v))
  .handler(async ({ context, data }) => {
    const acesso = await exigirMimo(context.supabase, context.userId);
    if (!(["administrador", "gestor"] as string[]).includes(acesso.papel)) throw Error("Acesso negado.");
    const { data: pedidos, error } = await context.supabase.from("mimo_tira_pedidos_seguros")
      .select("id,lead_id,total,frete,status,created_at,documento").eq("empresa_id", acesso.empresaId)
      .gte("created_at", `${data.inicio}T00:00:00-03:00`).lte("created_at", `${data.fim}T23:59:59.999-03:00`)
      .order("created_at", { ascending: true }).range(0, 1000000);
    if (error) throw Error("Não foi possível carregar as vendas por canal.");
    // Mesmo valor do Tele-venda: sem o frete cobrado do cliente (as NFs do Omie também já vêm sem frete).
    const { valorVendido } = await import("./mimo-pedidos-confirmados.server");
    const vendas: VendaCanalEntrada[] = (pedidos ?? []).map((p) => {
      const d = documento(p.documento);
      return { id: p.id ?? "", leadId: p.lead_id, cliente: typeof d.cliente === "string" ? d.cliente : "", total: valorVendido({ total: Number(p.total ?? 0), frete: Number(p.frete ?? 0), fretePagador: typeof d.fretePagador === "string" ? d.fretePagador : null }), createdAt: p.created_at ?? "", status: p.status ?? "", amostra: d.amostra, tabela: d.tabela };
    });
    return agregarVendasPorCanal(vendas, data.inicio, data.fim);
  });

const ate93Dias = (v: { inicio: string; fim: string }) => (Date.parse(v.fim) - Date.parse(v.inicio)) / 86400000 <= 92;
async function exigirGestao(context: { supabase: Parameters<typeof exigirMimo>[0]; userId: string }) {
  const acesso = await exigirMimo(context.supabase, context.userId);
  if (!(["administrador", "gestor"] as string[]).includes(acesso.papel)) throw Error("Acesso negado.");
  return acesso;
}

/**
 * Venda direta e indireta: NFs emitidas no Omie com o vendedor de cada uma. Responde à parte das vendas do
 * painel para a tabela não esperar o Omie; falha do Omie vira mensagem, não erro da página. A agregação por
 * canal é feita na tela com o canal dos vendedores (consultarCanaisVendedoresOmie): gravar um canal nunca
 * consulta o Omie de novo (gravações seguidas faziam o Omie bloquear por consumo repetido).
 */
export const consultarVendasOmiePorCanal = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth]).inputValidator((v: unknown) => entrada.parse(v))
  .handler(async ({ context, data }) => {
    const acesso = await exigirGestao(context);
    const { configOmie } = await import("./mimo-omie.server");
    const cfg = configOmie();
    if (!cfg || cfg.empresaId !== acesso.empresaId)
      return { disponivel: false as const, mensagem: "Integração Omie indisponível para esta empresa." };
    if (!ate93Dias(data))
      return { disponivel: false as const, mensagem: "Os canais do Omie consultam no máximo 93 dias. Reduza o período para vê-los." };
    const { consultarNotasCanaisOmie } = await import("./mimo-relatorios-omie.server");
    const { mensagemFalhaRelatorioOmie } = await import("./mimo-relatorios-omie.functions");
    try {
      const r = await consultarNotasCanaisOmie(cfg, data);
      const notas: NotaCanalOmie[] = r.notas.map((n) => ({
        id: n.id, data: n.data, clienteId: n.clienteId, cliente: n.cliente,
        liquidoCentavos: n.liquidoCentavos, vendedorId: n.vendedorId ?? null, pessoaFisica: !!n.pessoaFisica,
      }));
      return { disponivel: true as const, notas, vendedores: r.vendedores, parciaisSemValor: r.parciaisSemValor, invalidas: r.invalidas };
    } catch (erro) {
      console.error("[mimo-vendas-canal] Consulta ao Omie recusada");
      return { disponivel: false as const, mensagem: mensagemFalhaRelatorioOmie(erro) };
    }
  });

/** Canal de cada vendedor do Omie, só do banco (sem chamar o Omie). Sem a migração 0082: pendente. */
export const consultarCanaisVendedoresOmie = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const acesso = await exigirGestao(context);
    const { lerCanaisVendedoresOmie } = await import("./mimo-vendas-canal-omie.server");
    const { pendente, mapa } = await lerCanaisVendedoresOmie(context.supabase, acesso.empresaId);
    return { pendente, canais: [...mapa.entries()] };
  });

export const definirCanalVendedorOmie = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({
    vendedor: z.number().int().positive(),
    nome: z.string().max(200),
    canal: z.enum(["venda_direta", "venda_indireta", "tele_vendas", "ignorar"]).nullable(),
  }).strict().parse(v))
  .handler(async ({ context, data }) => {
    const acesso = await exigirGestao(context);
    const { vendedorCanalDb, migracaoCanalAusente } = await import("./mimo-vendas-canal-omie.server");
    const r = await vendedorCanalDb(context.supabase).rpc("mimo_omie_vendedor_canal_definir", {
      _empresa: acesso.empresaId, _vendedor: data.vendedor, _nome: data.nome.trim(), _canal: data.canal,
    });
    if (r.error) {
      if (migracaoCanalAusente(r.error)) throw Error("Falta aplicar a migração 0082 no banco para salvar o canal dos vendedores.");
      if (r.error.code === "42501") throw Error("Acesso negado.");
      throw Error("Não foi possível salvar o canal do vendedor.");
    }
    return { ok: true };
  });

/**
 * E-commerce: pedidos pagos da loja virtual pela API da própria loja (Shopify) mais o histórico da
 * Nuvem Shop já sincronizado no painel. Nunca vem do Omie (NF para CPF sem vendedor fica de fora lá).
 */
export const consultarVendasEcommerce = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth]).inputValidator((v: unknown) => entrada.parse(v))
  .handler(async ({ context, data }) => {
    const acesso = await exigirGestao(context);
    const { agregarVendasEcommerce } = await import("./mimo-vendas-ecommerce");
    const { pedidos, shopify, nuvem } = await lerPedidosLoja(context.supabase, acesso.empresaId, data);
    return { ...agregarVendasEcommerce(pedidos, data.inicio, data.fim), shopify, nuvem };
  });

type SituacaoShopify =
  | { conectada: false }
  | { conectada: true; erro: string }
  | { conectada: true; erro: null; pedidos: number; ignorados: IgnoradosLoja };

/** Pedidos pagos da loja virtual no período: Shopify (API) mais o histórico da Nuvem Shop. */
async function lerPedidosLoja(
  supabase: Parameters<typeof exigirMimo>[0],
  empresaId: string,
  data: { inicio: string; fim: string },
) {
  const { normalizarPedidosNuvem, normalizarPedidosShopify } = await import("./mimo-vendas-ecommerce");
  const nuvem = await supabase.from("mimo_nuvem_pedidos")
    .select("pedido_id,numero,status,pagamento,total,moeda,origem_created_at").eq("empresa_id", empresaId)
    .gte("origem_created_at", `${data.inicio}T00:00:00-03:00`).lte("origem_created_at", `${data.fim}T23:59:59.999-03:00`)
    .range(0, 100000);
  if (nuvem.error) throw Error("Não foi possível carregar os pedidos da Nuvem Shop.");
  const daNuvem = normalizarPedidosNuvem(nuvem.data ?? []);
  const { configShopify, listarPedidosShopify, ErroShopify } = await import("./mimo-shopify.server");
  const cfg = configShopify();
  let shopify: SituacaoShopify = { conectada: false };
  let daShopify: PedidoLoja[] = [];
  if (cfg) {
    try {
      const r = normalizarPedidosShopify(await listarPedidosShopify(cfg, data));
      daShopify = r.pedidos;
      shopify = { conectada: true, erro: null, pedidos: r.pedidos.length, ignorados: r.ignorados };
    } catch (erro) {
      console.error("[mimo-vendas-canal] Consulta à Shopify recusada");
      shopify = { conectada: true, erro: erro instanceof ErroShopify ? erro.message : "Não foi possível consultar a Shopify." };
    }
  }
  return { pedidos: [...daShopify, ...daNuvem.pedidos], shopify, nuvem: { pedidos: daNuvem.pedidos.length } };
}

const ate62Dias = (v: { inicio: string; fim: string }) => (Date.parse(v.fim) - Date.parse(v.inicio)) / 86400000 <= 61;
/**
 * Dashboard do canal Site: os pedidos pagos da loja virtual, um a um (número, data e valor, sem dados
 * do comprador), para a página montar os indicadores por dia. Mesma leitura e autorização do canal
 * E-commerce de Vendas por canal.
 */
export const consultarPedidosSite = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth]).inputValidator((v: unknown) => entrada.parse(v))
  .handler(async ({ context, data }) => {
    const acesso = await exigirGestao(context);
    if (!ate62Dias(data)) throw Error("O dashboard do site consulta no máximo 62 dias por vez.");
    return lerPedidosLoja(context.supabase, acesso.empresaId, data);
  });

/** Dashboard Distribuidor Regional: todos os pedidos do canal que contam como venda, a UF do lead e a tabela de preços. */
export const consultarDistribuidorRegional = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const acesso = await exigirGestao(context);
    const { tiraClient } = await import("./mimo-pedido-db");
    const db = tiraClient(context.supabase);
    const [lidos, config] = await Promise.all([
      db.from("mimo_tira_pedidos_seguros").select("id,lead_id,total,frete,created_at,documento")
        .eq("empresa_id", acesso.empresaId).filter("documento->>tabela", "eq", "distribuidor_regional")
        .not("status", "in", "(rascunho,cancelado)").order("created_at", { ascending: true }).range(0, 100000),
      db.from("mimo_tira_config_segura").select("catalogo").eq("empresa_id", acesso.empresaId).maybeSingle(),
    ]);
    if (lidos.error) throw Error("Não foi possível carregar os pedidos do canal.");
    if (config.error) throw Error("Não foi possível carregar a tabela de preços.");
    const { contaNasVendas, produtoSchema } = await import("./mimo-pedido");
    const { valorVendido } = await import("./mimo-pedidos-confirmados.server");
    const linhas = (lidos.data ?? []).map((p) => ({ p, d: documento(p.documento) })).filter(({ d }) => contaNasVendas(d.amostra));
    const ids = [...new Set(linhas.flatMap(({ p }) => (p.lead_id ? [p.lead_id] : [])))];
    const ufs = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 200) {
      const r = await context.supabase.from("mimo_leads").select("id,estado").eq("empresa_id", acesso.empresaId).in("id", ids.slice(i, i + 200));
      if (r.error) throw Error("Não foi possível carregar o estado dos distribuidores.");
      for (const l of r.data ?? []) if (l.estado) ufs.set(l.id, l.estado);
    }
    return {
      pedidos: linhas.map(({ p, d }) => ({
        id: p.id ?? "", leadId: p.lead_id, cliente: (typeof d.cliente === "string" && d.cliente) || "Cliente sem nome",
        uf: ufs.get(p.lead_id ?? "") ?? "Sem estado", criadoEm: p.created_at ?? "",
        valor: valorVendido({ total: Number(p.total ?? 0), frete: Number(p.frete ?? 0), fretePagador: typeof d.fretePagador === "string" ? d.fretePagador : null }),
      })),
      precos: z.array(produtoSchema).parse(config.data?.catalogo ?? []).filter((p) => p.precoDistribuidor != null)
        .map((p) => ({ codigo: p.codigo, nome: p.nome, unidade: p.unidade, normal: p.preco, distribuidor: p.precoDistribuidor!, vendavel: p.ativo && !p.semEstoque })),
    };
  });
