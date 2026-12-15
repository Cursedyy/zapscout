import { z } from "zod";
import type { ConfigOmie } from "./mimo-omie.server";
import {
  CONTA_CORRENTE_OMIE,
  ETAPA_FATURAR_OMIE,
  type CondicaoParcelaOmie,
  type ProdutoOmie,
  type VendedorOmie,
} from "./mimo-omie-pedido";

/**
 * Chamadas ao Omie do envio de pedidos. Leituras: ListarEtapasFaturamento, ListarContasCorrentes,
 * ListarParcelas, ListarVendedores, ListarProdutos (só os códigos do pedido), ListarClientes (pelo
 * CNPJ/CPF) e ConsultarPedido (pelo código de integração). Escritas: IncluirCliente e IncluirPedido,
 * uma tentativa cada, sem repetição automática.
 */
const BASE = "https://app.omie.com.br/api/v1/";
const fetchOmie: typeof fetch = (...args) => globalThis.fetch(...args);

export class FalhaOmie extends Error {
  constructor(
    message: string,
    /** "recusa" = o Omie respondeu com erro de validação; "incerta" = rede/tempo/resposta estranha. */
    readonly tipo: "recusa" | "incerta",
    readonly codigo = "",
  ) {
    super(message);
  }
}

function limpar(texto: string, cfg: ConfigOmie) {
  return texto
    .split(cfg.appKey)
    .join("***")
    .split(cfg.secret)
    .join("***")
    .replace(/^ERROR:\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

export async function chamarOmie(
  cfg: ConfigOmie,
  endpoint: string,
  call: string,
  param: object,
  fetcher: typeof fetch = fetchOmie,
): Promise<Record<string, unknown>> {
  let resposta: Response;
  try {
    resposta = await fetcher(`${BASE}${endpoint}`, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(25_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ call, app_key: cfg.appKey, app_secret: cfg.secret, param: [param] }),
    });
  } catch {
    throw new FalhaOmie("O Omie não respondeu a tempo.", "incerta");
  }
  const bruto: unknown = await resposta.json().catch(() => undefined);
  const corpo = bruto && typeof bruto === "object" ? (bruto as Record<string, unknown>) : {};
  const falha = typeof corpo.faultstring === "string" ? corpo.faultstring : "";
  const codigo = typeof corpo.faultcode === "string" ? corpo.faultcode : "";
  if (falha || codigo) {
    if (/consumo redundante|too many|limite de requisi/i.test(falha))
      throw new FalhaOmie(
        "O Omie limitou as consultas repetidas. Aguarde 1 minuto e tente de novo.",
        "recusa",
        codigo,
      );
    if (
      /app[_ -]?(key|secret)|credencia/i.test(falha) ||
      resposta.status === 401 ||
      resposta.status === 403
    )
      throw new FalhaOmie("O Omie recusou as credenciais do aplicativo.", "recusa", codigo);
    if (codigo.startsWith("SOAP-ENV:Client"))
      throw new FalhaOmie(limpar(falha, cfg), "recusa", codigo);
    throw new FalhaOmie("O Omie respondeu com erro interno.", "incerta", codigo);
  }
  if (!resposta.ok || !bruto)
    throw new FalhaOmie(`O Omie respondeu HTTP ${resposta.status}.`, "incerta");
  return corpo;
}

/** "Não existem registros" / "não cadastrado" = lista vazia, não erro. */
const naoEncontrado = (e: unknown) =>
  e instanceof FalhaOmie &&
  e.tipo === "recusa" &&
  /n[aã]o existem registros|n[aã]o cadastrad|nenhum registro/i.test(e.message);

// Cadastros que mudam pouco ficam 10 min na memória do servidor: menos chamadas repetidas ao Omie
// (que bloqueia "consumo redundante") entre a prévia e o envio.
const cache = new Map<string, { ate: number; valor: unknown }>();
async function guardado<T>(chave: string, buscar: () => Promise<T>): Promise<T> {
  const atual = cache.get(chave);
  if (atual && atual.ate > Date.now()) return atual.valor as T;
  const valor = await buscar();
  cache.set(chave, { ate: Date.now() + 10 * 60_000, valor });
  return valor;
}
export function limparCacheOmie() {
  cache.clear();
}

/** Etapas da Venda de Produto (operação 11): código -> nome. */
export async function etapasVendaOmie(cfg: ConfigOmie, fetcher?: typeof fetch) {
  return guardado(`etapas:${cfg.appKey}`, async () => {
    const r = await chamarOmie(
      cfg,
      "produtos/etapafat/",
      "ListarEtapasFaturamento",
      { pagina: 1, registros_por_pagina: 50 },
      fetcher,
    );
    const cadastros = z
      .array(
        z.object({
          cCodOperacao: z.string().optional(),
          etapas: z
            .array(
              z.object({
                cCodigo: z.string(),
                cDescricao: z.string(),
                cInativo: z.string().optional(),
              }),
            )
            .nullish(),
        }),
      )
      .catch([])
      .parse(r.cadastros);
    // Operação 11 = Venda de Produto.
    const venda = cadastros.find((c) => c.cCodOperacao === "11");
    return (venda?.etapas ?? []).filter((e) => e.cInativo !== "S");
  });
}

export async function etapaFaturarOmie(cfg: ConfigOmie, fetcher?: typeof fetch) {
  const etapas = await etapasVendaOmie(cfg, fetcher);
  const etapa = etapas.find((e) => e.cDescricao.trim().toLowerCase() === ETAPA_FATURAR_OMIE);
  if (!etapa)
    throw new FalhaOmie(
      'A etapa "Faturar" da Venda de Produto não foi encontrada no Omie.',
      "recusa",
    );
  return etapa.cCodigo;
}

export type PedidoDoCliente = {
  numero: string;
  etapa: string;
  /** AAAA-MM-DD */
  incluidoEm: string;
  total: number;
  faturado: boolean;
  integracao: string;
};

/** Pedidos de venda do cliente incluídos desde `desde` (AAAA-MM-DD), sem os cancelados. */
export async function pedidosDoClienteOmie(
  cfg: ConfigOmie,
  codigoCliente: number,
  desde: string,
  fetcher?: typeof fetch,
): Promise<PedidoDoCliente[]> {
  const etapas = new Map(
    (await etapasVendaOmie(cfg, fetcher)).map((e) => [e.cCodigo, e.cDescricao.trim()]),
  );
  try {
    const r = await chamarOmie(
      cfg,
      "produtos/pedido/",
      "ListarPedidos",
      {
        pagina: 1,
        registros_por_pagina: 50,
        apenas_importado_api: "N",
        filtrar_por_cliente: codigoCliente,
        filtrar_por_data_de: desde.split("-").reverse().join("/"),
      },
      fetcher,
    );
    const lista = z
      .array(
        z.object({
          cabecalho: z.object({
            numero_pedido: z.union([z.string(), z.number()]).transform(String),
            etapa: z.string().catch(""),
            codigo_pedido_integracao: z.string().catch(""),
          }),
          total_pedido: z.object({ valor_total_pedido: z.number() }).partial().catch({}),
          infoCadastro: z
            .object({ dInc: z.string(), cancelado: z.string(), faturado: z.string() })
            .partial()
            .catch({}),
        }),
      )
      .catch([])
      .parse(r.pedido_venda_produto);
    return lista
      .filter((p) => p.infoCadastro.cancelado !== "S")
      .map((p) => ({
        numero: p.cabecalho.numero_pedido,
        etapa: etapas.get(p.cabecalho.etapa) ?? p.cabecalho.etapa,
        incluidoEm: (p.infoCadastro.dInc ?? "").split("/").reverse().join("-"),
        total: Math.round((p.total_pedido.valor_total_pedido ?? 0) * 100),
        faturado: p.infoCadastro.faturado === "S",
        integracao: p.cabecalho.codigo_pedido_integracao,
      }));
  } catch (e) {
    if (naoEncontrado(e)) return [];
    throw e;
  }
}

export type PedidoPainelNoOmie = {
  numeroOmie: string;
  etapa: string;
  faturado: boolean;
  cancelado: boolean;
};

const CHAVE_PEDIDOS_API = (cfg: ConfigOmie) => `pedidos-api:${cfg.appKey}`;

/**
 * Pedidos que o painel criou no Omie (código de integração MIMO-<número>) desde `desde`
 * (AAAA-MM-DD): número do painel -> situação no Omie. Uma leitura paginada (só os importados pela
 * API), guardada 10 min; o envio limpa a guarda para a etapa aparecer na hora.
 */
export async function pedidosDoPainelNoOmie(
  cfg: ConfigOmie,
  desde: string,
  fetcher?: typeof fetch,
) {
  return guardado(`${CHAVE_PEDIDOS_API(cfg)}:${desde}`, async () => {
    const etapas = new Map(
      (await etapasVendaOmie(cfg, fetcher)).map((e) => [e.cCodigo, e.cDescricao.trim()]),
    );
    const mapa: Record<number, PedidoPainelNoOmie> = {};
    for (let pagina = 1; pagina <= 10; pagina++) {
      let r: Record<string, unknown>;
      try {
        r = await chamarOmie(
          cfg,
          "produtos/pedido/",
          "ListarPedidos",
          {
            pagina,
            registros_por_pagina: 100,
            apenas_importado_api: "S",
            filtrar_por_data_de: desde.split("-").reverse().join("/"),
          },
          fetcher,
        );
      } catch (e) {
        if (naoEncontrado(e)) break;
        throw e;
      }
      const lista = z
        .array(
          z.object({
            cabecalho: z.object({
              numero_pedido: z.union([z.string(), z.number()]).transform(String),
              etapa: z.string().catch(""),
              codigo_pedido_integracao: z.string().catch(""),
            }),
            infoCadastro: z
              .object({ cancelado: z.string(), faturado: z.string() })
              .partial()
              .catch({}),
          }),
        )
        .catch([])
        .parse(r.pedido_venda_produto);
      for (const p of lista) {
        const m = /^MIMO-(\d+)$/.exec(p.cabecalho.codigo_pedido_integracao.trim());
        if (!m) continue;
        const atual: PedidoPainelNoOmie = {
          numeroOmie: p.cabecalho.numero_pedido,
          etapa: etapas.get(p.cabecalho.etapa) ?? p.cabecalho.etapa,
          faturado: p.infoCadastro.faturado === "S",
          cancelado: p.infoCadastro.cancelado === "S",
        };
        const numero = Number(m[1]);
        // Um cancelado nunca esconde outro ativo do mesmo número.
        if (!mapa[numero] || mapa[numero].cancelado) mapa[numero] = atual;
      }
      const total = z.number().catch(1).parse(r.total_de_paginas);
      if (pagina >= total) break;
    }
    return mapa;
  });
}

/** Depois de criar um pedido, a próxima leitura busca o Omie de novo. */
export function esquecerPedidosDoPainelNoOmie(cfg: ConfigOmie) {
  for (const chave of cache.keys())
    if (chave.startsWith(CHAVE_PEDIDOS_API(cfg))) cache.delete(chave);
}

export async function contaCorrenteOmie(cfg: ConfigOmie, fetcher?: typeof fetch) {
  return guardado(`conta:${cfg.appKey}`, async () => {
    const r = await chamarOmie(
      cfg,
      "geral/contacorrente/",
      "ListarContasCorrentes",
      { pagina: 1, registros_por_pagina: 100 },
      fetcher,
    );
    const contas = z
      .array(
        z.object({ nCodCC: z.number(), descricao: z.string(), inativo: z.string().optional() }),
      )
      .catch([])
      .parse(r.ListarContasCorrentes);
    const conta = contas.filter(
      (c) => c.inativo !== "S" && c.descricao.trim() === CONTA_CORRENTE_OMIE,
    );
    if (conta.length !== 1)
      throw new FalhaOmie(
        `A conta corrente "${CONTA_CORRENTE_OMIE}" não foi encontrada no Omie.`,
        "recusa",
      );
    return conta[0]!.nCodCC;
  });
}

export async function condicoesParcelaOmie(cfg: ConfigOmie, fetcher?: typeof fetch) {
  return guardado(`parcelas:${cfg.appKey}`, async () => {
    const r = await chamarOmie(
      cfg,
      "geral/parcelas/",
      "ListarParcelas",
      { pagina: 1, registros_por_pagina: 500 },
      fetcher,
    );
    return z
      .array(z.object({ nCodigo: z.string(), cDescricao: z.string(), nParcelas: z.number() }))
      .catch([])
      .parse(r.cadastros)
      .map((c): CondicaoParcelaOmie => ({
        codigo: c.nCodigo,
        descricao: c.cDescricao,
        parcelas: c.nParcelas,
      }));
  });
}

export async function vendedoresOmie(cfg: ConfigOmie, fetcher?: typeof fetch) {
  return guardado(`vendedores:${cfg.appKey}`, async () => {
    const r = await chamarOmie(
      cfg,
      "geral/vendedores/",
      "ListarVendedores",
      { pagina: 1, registros_por_pagina: 100 },
      fetcher,
    );
    return z
      .array(z.object({ codigo: z.number(), nome: z.string(), inativo: z.string().optional() }))
      .catch([])
      .parse(r.cadastro)
      .filter((v) => v.inativo !== "S")
      .map((v): VendedorOmie => ({ codigo: v.codigo, nome: v.nome.trim() }));
  });
}

export async function produtosOmie(cfg: ConfigOmie, codigos: string[], fetcher?: typeof fetch) {
  const unicos = [...new Set(codigos)].sort();
  const mapa = new Map<string, ProdutoOmie>();
  if (!unicos.length) return mapa;
  try {
    const r = await chamarOmie(
      cfg,
      "geral/produtos/",
      "ListarProdutos",
      {
        pagina: 1,
        registros_por_pagina: 100,
        apenas_importado_api: "N",
        filtrar_apenas_omiepdv: "N",
        produtosPorCodigo: unicos.map((codigo) => ({ codigo })),
      },
      fetcher,
    );
    const lista = z
      .array(
        z.object({
          codigo_produto: z.number(),
          codigo: z.string(),
          descricao: z.string(),
          inativo: z.string().optional(),
        }),
      )
      .catch([])
      .parse(r.produto_servico_cadastro);
    for (const p of lista)
      if (unicos.includes(p.codigo.trim()))
        mapa.set(p.codigo.trim(), {
          id: p.codigo_produto,
          codigo: p.codigo.trim(),
          descricao: p.descricao.trim(),
          inativo: p.inativo === "S",
        });
  } catch (e) {
    if (!naoEncontrado(e)) throw e;
  }
  return mapa;
}

const clienteSchema = z.object({
  codigo_cliente_omie: z.number(),
  razao_social: z.string(),
  estado: z.string().optional().catch(undefined),
  inativo: z.string().optional(),
});

/**
 * Categoria do Omie para remessa de amostra: a única ativa, não totalizadora, com "amostra" na
 * descrição. Nenhuma ou mais de uma = null (o pedido vai na categoria de venda, com aviso).
 */
export async function categoriaAmostraOmie(cfg: ConfigOmie, fetcher?: typeof fetch) {
  return guardado(`categoria-amostra:${cfg.appKey}`, async () => {
    const achadas: string[] = [];
    for (let pagina = 1; pagina <= 5; pagina++) {
      const r = await chamarOmie(
        cfg,
        "geral/categorias/",
        "ListarCategorias",
        { pagina, registros_por_pagina: 500 },
        fetcher,
      );
      const lista = z
        .array(
          z.object({
            codigo: z.string(),
            descricao: z.string().catch(""),
            conta_inativa: z.string().optional().catch(undefined),
            totalizadora: z.string().optional().catch(undefined),
          }),
        )
        .catch([])
        .parse(r.categoria_cadastro);
      for (const c of lista)
        if (c.conta_inativa !== "S" && c.totalizadora !== "S" && /amostra/i.test(c.descricao))
          achadas.push(c.codigo.trim());
      const total = z.number().catch(1).parse(r.total_de_paginas);
      if (pagina >= total) break;
    }
    return achadas.length === 1 ? achadas[0]! : null;
  });
}

/** Clientes ativos do Omie com o CNPJ/CPF (só dígitos). */
export async function clientesPorDocumento(
  cfg: ConfigOmie,
  documento: string,
  fetcher?: typeof fetch,
) {
  try {
    const r = await chamarOmie(
      cfg,
      "geral/clientes/",
      "ListarClientes",
      { pagina: 1, registros_por_pagina: 20, clientesFiltro: { cnpj_cpf: documento } },
      fetcher,
    );
    return z
      .array(clienteSchema)
      .catch([])
      .parse(r.clientes_cadastro)
      .filter((c) => c.inativo !== "S");
  } catch (e) {
    if (naoEncontrado(e)) return [];
    throw e;
  }
}

export async function clientePorIntegracao(
  cfg: ConfigOmie,
  integracao: string,
  fetcher?: typeof fetch,
) {
  try {
    const r = await chamarOmie(
      cfg,
      "geral/clientes/",
      "ConsultarCliente",
      { codigo_cliente_integracao: integracao },
      fetcher,
    );
    return clienteSchema.parse(r);
  } catch (e) {
    if (naoEncontrado(e)) return null;
    throw e;
  }
}

export async function incluirClienteOmie(
  cfg: ConfigOmie,
  cliente: { codigo_cliente_integracao: string },
  fetcher?: typeof fetch,
) {
  try {
    const r = await chamarOmie(cfg, "geral/clientes/", "IncluirCliente", cliente, fetcher);
    const ok = z
      .object({ codigo_cliente_omie: z.number(), codigo_status: z.string() })
      .safeParse(r);
    if (ok.success && ok.data.codigo_status === "0") return ok.data.codigo_cliente_omie;
  } catch (e) {
    if (e instanceof FalhaOmie && e.tipo === "recusa" && !/j[aá] cadastrad/i.test(e.message))
      throw e;
  }
  // Resposta incerta ou "já cadastrado": confere pelo código de integração antes de qualquer coisa.
  const existente = await clientePorIntegracao(cfg, cliente.codigo_cliente_integracao, fetcher);
  if (existente) return existente.codigo_cliente_omie;
  throw new FalhaOmie(
    "O cadastro do cliente no Omie não foi confirmado. Confira no Omie antes de tentar de novo.",
    "incerta",
  );
}

const pedidoRemotoSchema = z.object({
  cabecalho: z.object({
    codigo_pedido: z.number(),
    numero_pedido: z.union([z.string(), z.number()]).transform(String),
    etapa: z.string().optional(),
  }),
  total_pedido: z.object({ valor_total_pedido: z.number() }).partial().optional(),
  infoCadastro: z
    .object({ cancelado: z.string().optional(), faturado: z.string().optional() })
    .partial()
    .optional(),
});
export type PedidoRemoto = z.infer<typeof pedidoRemotoSchema>;

/** Pedido já criado pelo painel (código de integração MIMO-<número>), ou null. */
export async function pedidoPorIntegracao(
  cfg: ConfigOmie,
  integracao: string,
  fetcher?: typeof fetch,
) {
  try {
    const r = await chamarOmie(
      cfg,
      "produtos/pedido/",
      "ConsultarPedido",
      { codigo_pedido_integracao: integracao },
      fetcher,
    );
    const pedido = pedidoRemotoSchema.safeParse(r.pedido_venda_produto ?? r);
    if (!pedido.success)
      throw new FalhaOmie("O Omie devolveu o pedido num formato inesperado.", "incerta");
    return pedido.data;
  } catch (e) {
    if (naoEncontrado(e)) return null;
    throw e;
  }
}

export async function incluirPedidoOmie(
  cfg: ConfigOmie,
  pedido: { cabecalho: { codigo_pedido_integracao: string } },
  fetcher?: typeof fetch,
) {
  const integracao = pedido.cabecalho.codigo_pedido_integracao;
  try {
    const r = await chamarOmie(cfg, "produtos/pedido/", "IncluirPedido", pedido, fetcher);
    const ok = z
      .object({
        codigo_pedido: z.number(),
        numero_pedido: z.union([z.string(), z.number()]).transform(String),
        codigo_status: z.string(),
      })
      .safeParse(r);
    if (ok.success && ok.data.codigo_status === "0") return ok.data;
  } catch (e) {
    if (
      e instanceof FalhaOmie &&
      e.tipo === "recusa" &&
      !/j[aá] cadastrad|j[aá] existe/i.test(e.message)
    )
      throw e;
  }
  const existente = await pedidoPorIntegracao(cfg, integracao, fetcher);
  if (existente)
    return {
      codigo_pedido: existente.cabecalho.codigo_pedido,
      numero_pedido: existente.cabecalho.numero_pedido,
      codigo_status: "0",
    };
  throw new FalhaOmie(
    "O Omie não confirmou a criação do pedido. Confira no Omie antes de tentar de novo.",
    "incerta",
  );
}
