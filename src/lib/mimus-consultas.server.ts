import type Anthropic from "@anthropic-ai/sdk";
import { podeAbrirPagina, type PapelMimo } from "./mimo-acesso";
import { carregarArvoreMimo } from "./mimo-arvore.functions";
import { listarCampanhasMimo } from "./mimo-campanhas.functions";
import { listarCarteiraMimo } from "./mimo-carteira.functions";
import {
  historicoCreditoClienteMimo,
  listarAnalisesCreditoMimo,
} from "./mimo-credito-historico.functions";
import { dashboardMimo, historicoMensalMimo } from "./mimo-dashboard.functions";
import { consultarDreMimo } from "./mimo-dre.functions";
import { listarEquipeMimo } from "./mimo-equipe.functions";
import { listarFeedbacksMimo } from "./mimo-feedback.functions";
import { consultarInadimplenciaMimo } from "./mimo-inadimplencia.functions";
import { listarInfluenciadoresMimo } from "./mimo-influenciadores.functions";
import { historicoLeadMimo, listarLeadsMimo, perdasMimo } from "./mimo-leads.functions";
import { carregarTiraMimo, listarPedidosMimo } from "./mimo-pedido.functions";
import { performanceMetaAdsMimo } from "./mimo-performance-ads.functions";
import { hojeMimo } from "./mimo-periodo";
import { listarRastreamentoMimo } from "./mimo-rastreamento.functions";
import {
  relatorioDemandaMesOmie,
  relatorioEstoqueOmie,
  relatorioNotasLiquidasOmie,
  relatorioSeparacaoOmie,
  relatorioSkuClientesOmie,
} from "./mimo-relatorios-omie.functions";
import { desempenhoRepresentantesComerciais } from "./mimo-representantes-comerciais.functions";
import { listarRepresentantesMimo } from "./mimo-representantes.functions";
import { salesPerformanceMimo } from "./mimo-sales-performance.functions";
import { consultarVendasEcommerce, consultarVendasPorCanal } from "./mimo-vendas-canal.functions";
import { consultarVendasMensais } from "./mimo-vendas-mensais.functions";
import { vendasPorVendedorMimo } from "./mimo-vendas-vendedor.functions";
import { mensagensLeadWhatsAppMimo } from "./mimo-whatsapp.functions";

type Args = Record<string, string | number | undefined>;

/**
 * Read-only queries the Mimus may run while answering. Each one calls the same server function the
 * page uses, inside the asker's own request: that function rechecks the session, the role and RLS,
 * so the Mimus never sees more than the person. Never add a function that writes.
 */
export type ConsultaMimus = {
  nome: string;
  descricao: string;
  /** Page whose access also decides if the query is offered to the role. */
  rota: string;
  campos?: Record<string, { type: "string" | "integer"; description?: string; enum?: string[] }>;
  obrigatorios?: string[];
  /** Keys whose numbers come in centavos and leave as "R$ 1.234,56". Other amounts are in reais. */
  centavos?: string[];
  executar: (args: Args) => Promise<unknown>;
};

const DATA = { type: "string", description: "AAAA-MM-DD" } as const;
const MES = { type: "string", description: "AAAA-MM" } as const;
const TEXTO = { type: "string" } as const;
const PAGINA = { type: "integer", description: "Página, começando em 1" } as const;
const PERIODO = { inicio: DATA, fim: DATA };
const DE_ATE = ["inicio", "fim"];

const texto = (v: Args[string]) => (v === undefined ? "" : String(v));
const periodo = (a: Args) => ({ inicio: texto(a.inicio), fim: texto(a.fim) });
const pagina = (a: Args) => Math.max(1, Number(a.pagina) || 1);
/** Day limits in Brasília time as the ISO instants the lead filters expect. */
const instante = (dia: Args[string], hora: string) =>
  dia ? new Date(`${dia}T${hora}-03:00`).toISOString() : null;
const instantes = (a: Args) => ({
  inicio: instante(a.inicio, "00:00:00"),
  fim: instante(a.fim, "23:59:59.999"),
});
const comBusca = <T>(linhas: T[], busca: Args[string]) => {
  const termo = texto(busca).trim().toLowerCase();
  return termo ? linhas.filter((l) => JSON.stringify(l).toLowerCase().includes(termo)) : linhas;
};
type PedidoLista = Awaited<ReturnType<typeof listarPedidosMimo>>["itens"][number];
const resumoPedido = ({
  numero,
  status,
  created_at,
  updated_at,
  documento: d,
  ...p
}: PedidoLista) => ({
  numero,
  status,
  criadoEm: created_at,
  atualizadoEm: updated_at,
  cliente: d.cliente,
  cnpj: d.faturamento.cnpj,
  canal: d.canalVenda,
  itens: d.itens.map((i) => `${i.quantidade}x ${i.nome}`),
  pagamento: d.pagamento.forma,
  faturadoEm: d.pagamento.faturadoEm,
  amostra: !!d.amostra,
  observacoes: d.observacoes,
  produtos: p.produtos,
  frete: p.frete,
  total: p.total,
});

export const CONSULTAS_MIMUS: ConsultaMimus[] = [
  {
    nome: "painel_comercial",
    descricao:
      "Leads, qualificados, novos clientes, conversão, receita e investimento do período (até 1 ano). Para vendedor, só os próprios leads.",
    rota: "/mimo",
    campos: { ...PERIODO, campanha: TEXTO },
    obrigatorios: DE_ATE,
    // O retorno por campanha sai em trafego_pago.
    executar: async (a) => {
      const r = await dashboardMimo({ data: { ...periodo(a), campanha: texto(a.campanha) } });
      return { ...r, retorno: undefined };
    },
  },
  {
    nome: "historico_mensal",
    descricao:
      "Resumo dos últimos 6 meses fechados: leads, clientes, receita, investimento e vendas.",
    rota: "/mimo",
    centavos: ["orcado", "realizado", "diferenca"],
    executar: () => historicoMensalMimo(),
  },
  {
    nome: "vendas_diarias",
    descricao:
      "Meta, realizado, falta e projeção de vendas do Tele-venda em um mês, dia a dia. Use para faturamento e meta do mês.",
    rota: "/mimo/equipe",
    campos: { mes: MES },
    obrigatorios: ["mes"],
    centavos: [
      "orcado",
      "realizado",
      "diferenca",
      "pedidos",
      "orcadoOriginal",
      "falta",
      "excedente",
      "metaPorDia",
      "faltaHoje",
      "projecao",
    ],
    executar: (a) => consultarVendasMensais({ data: { competencia: `${a.mes}-01` } }),
  },
  {
    nome: "vendas_por_vendedor",
    descricao: "Vendido, faturado, meta e comissão de cada vendedor no período.",
    rota: "/mimo/relatorios-omie",
    campos: PERIODO,
    obrigatorios: DE_ATE,
    centavos: [
      "valor",
      "faturado",
      "faturadoSemForma",
      "pix",
      "cartao",
      "boleto",
      "comissao",
      "meta",
      "metaCentavos",
      "realizado",
      "realizadoMeta",
    ],
    executar: (a) => vendasPorVendedorMimo({ data: periodo(a) }),
  },
  {
    nome: "funil_televendas",
    descricao: "Funil do Tele-venda: contatos, respostas, propostas, convertidos e valor.",
    rota: "/mimo/equipe",
    campos: { periodo: { type: "string", enum: ["hoje", "ontem", "semana", "mes"] } },
    obrigatorios: ["periodo"],
    centavos: ["valorPedidos", "valor"],
    executar: async (a) => ({
      ...(await salesPerformanceMimo({ data: { periodo: a.periodo as "hoje" } })),
      metas: undefined,
    }),
  },
  {
    nome: "inadimplencia",
    descricao:
      "Contas a receber do Omie por data de vencimento: vencido, recebido, a vencer, faixas de atraso e clientes que devem.",
    rota: "/mimo/inadimplencia",
    campos: PERIODO,
    obrigatorios: DE_ATE,
    centavos: ["valor", "vencidoValor", "emAbertoValor"],
    executar: async (a) => {
      const r = await consultarInadimplenciaMimo({
        data: { de: texto(a.inicio), ate: texto(a.fim) },
      });
      return r.disponivel ? r.resultado : r;
    },
  },
  {
    nome: "pedidos",
    descricao:
      "Pedidos do Tira-pedido, 25 por página. A busca aceita o número do pedido ou o nome do cliente.",
    rota: "/mimo/pedidos",
    campos: {
      ...PERIODO,
      busca: TEXTO,
      status: {
        type: "string",
        enum: [
          "rascunho",
          "aguardando_pagamento",
          "confirmado",
          "faturado",
          "enviado",
          "entregue",
          "cancelado",
        ],
      },
      pagina: PAGINA,
    },
    centavos: ["produtos", "frete", "total"],
    executar: async (a) => {
      const r = await listarPedidosMimo({
        data: {
          busca: texto(a.busca),
          status: (a.status as "rascunho") ?? null,
          inicio: a.inicio ? texto(a.inicio) : null,
          fim: a.fim ? texto(a.fim) : null,
          pagina: pagina(a),
        },
      });
      return { quantidade: r.total, pedidos: r.itens.map(resumoPedido) };
    },
  },
  {
    nome: "leads",
    descricao:
      "Leads do CRM, 30 por página, do mais novo ao mais antigo. A busca aceita empresa, contato ou telefone. Traz o id usado em historico_lead e mensagens_lead.",
    rota: "/mimo/leads",
    campos: {
      ...PERIODO,
      busca: TEXTO,
      etapa: {
        type: "string",
        enum: ["novo", "contato_realizado", "em_negociacao", "pedido_fechado", "perdido"],
      },
      perfil: {
        type: "string",
        enum: ["emporio", "supermercado", "farmacia", "distribuidor", "representante", "outro"],
      },
      origem: { type: "string", enum: ["meta_ads", "whatsapp", "indicacao", "organico", "outra"] },
      pagina: PAGINA,
    },
    executar: (a) =>
      listarLeadsMimo({
        data: {
          ...instantes(a),
          busca: texto(a.busca),
          etapa: texto(a.etapa),
          perfil: texto(a.perfil),
          origem: texto(a.origem),
          responsavel: "",
          pagina: pagina(a) - 1,
        },
      }),
  },
  {
    nome: "historico_lead",
    descricao: "Mudanças registradas em um lead.",
    rota: "/mimo/leads",
    campos: { id: { type: "string", description: "id vindo de leads" } },
    obrigatorios: ["id"],
    executar: (a) => historicoLeadMimo({ data: { id: texto(a.id) } }),
  },
  {
    nome: "mensagens_lead",
    descricao: "Últimas 30 mensagens de WhatsApp trocadas com um lead.",
    rota: "/mimo/leads",
    campos: { id: { type: "string", description: "id vindo de leads" } },
    obrigatorios: ["id"],
    executar: (a) => mensagensLeadWhatsAppMimo({ data: { leadId: texto(a.id), pagina: 0 } }),
  },
  {
    nome: "perdas",
    descricao: "Quantidade de leads perdidos por motivo no período.",
    rota: "/mimo/perdas",
    campos: PERIODO,
    executar: async (a) => {
      const { linhas } = await perdasMimo({ data: instantes(a) });
      const motivos: Record<string, number> = {};
      for (const { motivo_perda_codigo: m } of linhas)
        motivos[m ?? "sem_motivo"] = (motivos[m ?? "sem_motivo"] ?? 0) + 1;
      return { quantidade: linhas.length, motivos };
    },
  },
  {
    nome: "carteira",
    descricao:
      "Lojas da Carteira de clientes, 30 por página. A busca aceita nome, rede, cidade ou CNPJ.",
    rota: "/mimo/carteira",
    campos: {
      busca: TEXTO,
      rede: TEXTO,
      cidade: TEXTO,
      uf: TEXTO,
      agenda: { type: "string", enum: ["hoje", "atrasados", "sem"] },
      pagina: PAGINA,
    },
    executar: (a) =>
      listarCarteiraMimo({
        data: {
          busca: texto(a.busca),
          rede: texto(a.rede),
          cidade: texto(a.cidade),
          uf: texto(a.uf),
          agenda: texto(a.agenda) as "hoje",
          pagina: pagina(a) - 1,
        },
      }),
  },
  {
    nome: "analises_credito",
    descricao:
      "Análises de crédito. Com CNPJ/CPF, o histórico do cliente; sem ele, a lista (filtrada pela busca).",
    rota: "/mimo/analise-credito",
    campos: { documento: { type: "string", description: "CNPJ ou CPF" }, busca: TEXTO },
    centavos: ["limite_centavos"],
    executar: async (a) => {
      if (a.documento)
        return historicoCreditoClienteMimo({ data: { documento: texto(a.documento) } });
      const r = await listarAnalisesCreditoMimo();
      return r.pendente ? r : { ...r, clientes: comBusca(r.clientes, a.busca) };
    },
  },
  {
    nome: "estoque",
    descricao: "Estoque atual por produto no Omie, com mínimo, custo e valor.",
    rota: "/mimo/equipe",
    centavos: [
      "custoOmie",
      "custoArvore",
      "precoVenda",
      "valorCustoOmie",
      "valorCustoArvore",
      "valorVenda",
    ],
    executar: () => relatorioEstoqueOmie({ data: { data: hojeMimo() } }),
  },
  {
    nome: "produtos_vendidos_mes",
    descricao: "Quantidade vendida de cada produto em um mês, pelas notas do Omie.",
    rota: "/mimo/equipe",
    campos: { mes: MES },
    obrigatorios: ["mes"],
    executar: (a) => relatorioDemandaMesOmie({ data: { mes: texto(a.mes) } }),
  },
  {
    nome: "notas_omie",
    descricao: "Notas fiscais emitidas no Omie e o faturamento líquido do período (até 93 dias).",
    rota: "/mimo/relatorios-omie",
    campos: PERIODO,
    obrigatorios: DE_ATE,
    centavos: [
      "totalCentavos",
      "freteCentavos",
      "descontoCentavos",
      "devolvidoCentavos",
      "liquidoCentavos",
    ],
    executar: (a) => relatorioNotasLiquidasOmie({ data: periodo(a) }),
  },
  {
    nome: "mix_por_cliente",
    descricao: "Quantos produtos cada cliente compra e quais ainda não compra (até 93 dias).",
    rota: "/mimo/relatorios-omie",
    campos: PERIODO,
    obrigatorios: DE_ATE,
    executar: (a) => relatorioSkuClientesOmie({ data: periodo(a) }),
  },
  {
    nome: "separacao",
    descricao: "Produtos e pedidos na etapa de separação do Omie agora.",
    rota: "/mimo/relatorios-omie",
    executar: () => relatorioSeparacaoOmie(),
  },
  {
    nome: "vendas_por_canal",
    descricao: "Vendas do painel por canal e mês. Não inclui a loja virtual.",
    rota: "/mimo/vendas-por-canal",
    campos: PERIODO,
    obrigatorios: DE_ATE,
    centavos: ["valor"],
    executar: async (a) => (await consultarVendasPorCanal({ data: periodo(a) })).meses,
  },
  {
    nome: "vendas_site",
    descricao: "Pedidos pagos da loja virtual por mês.",
    rota: "/mimo/vendas-por-canal",
    campos: PERIODO,
    obrigatorios: DE_ATE,
    centavos: ["valor"],
    executar: async (a) => ({
      ...(await consultarVendasEcommerce({ data: periodo(a) })),
      clientes: undefined,
    }),
  },
  {
    nome: "dre",
    descricao: "DRE do Tele-venda, orçado e realizado.",
    rota: "/mimo/dre",
    executar: () => consultarDreMimo(),
  },
  {
    nome: "trafego_pago",
    descricao:
      "Campanhas do Meta Ads em um mês: investimento, leads, qualificados, convertidos e faturamento.",
    rota: "/mimo/trafego-pago",
    campos: { mes: MES },
    obrigatorios: ["mes"],
    centavos: ["investimento", "faturamento"],
    executar: async (a) => ({
      ...(await performanceMetaAdsMimo({ data: { competencia: `${a.mes}-01` } })),
      metas: undefined,
      historico: undefined,
    }),
  },
  {
    nome: "entregas",
    descricao: "Pedidos faturados, enviados e entregues, 20 por página.",
    rota: "/mimo/rastreamento",
    campos: {
      busca: TEXTO,
      status: { type: "string", enum: ["faturado", "enviado", "entregue"] },
      pagina: PAGINA,
    },
    centavos: ["produtos", "frete", "total"],
    executar: async (a) => {
      const r = await listarRastreamentoMimo({
        data: {
          busca: texto(a.busca),
          status: (a.status as "faturado") ?? null,
          pagina: pagina(a),
        },
      });
      return { quantidade: r.total, entregas: r.itens.map(resumoPedido) };
    },
  },
  {
    nome: "catalogo_precos",
    descricao: "Produtos do Tira-pedido com preço e peso.",
    rota: "/mimo/tira-pedido",
    centavos: ["preco"],
    executar: async () => (await carregarTiraMimo()).catalogo,
  },
  {
    nome: "arvore_comercial",
    descricao: "Custo e preço de cada produto por canal na Árvore Comercial.",
    rota: "/mimo/arvore-comercial",
    executar: async () => (await carregarArvoreMimo()).dados,
  },
  {
    nome: "campanhas",
    descricao: "Campanhas comerciais: período, produtos, condições e situação.",
    rota: "/mimo/campanhas",
    executar: async () =>
      (await listarCampanhasMimo()).campanhas.map((c) => ({ ...c, imagens: undefined })),
  },
  {
    nome: "representantes_comerciais",
    descricao: "Clientes, pedidos, faturamento e comissão por representante comercial no período.",
    rota: "/mimo/representantes-comerciais",
    campos: PERIODO,
    obrigatorios: DE_ATE,
    centavos: ["faturamento", "comissao"],
    executar: (a) =>
      desempenhoRepresentantesComerciais({ data: { de: texto(a.inicio), ate: texto(a.fim) } }),
  },
  {
    nome: "inscricoes_representantes",
    descricao: "Pessoas inscritas para ser representante.",
    rota: "/mimo/representantes",
    campos: { busca: TEXTO },
    executar: async (a) => comBusca(await listarRepresentantesMimo(), a.busca),
  },
  {
    nome: "influenciadores",
    descricao: "Influenciadores inscritos.",
    rota: "/mimo/influenciadores",
    campos: { busca: TEXTO },
    executar: async (a) => comBusca(await listarInfluenciadoresMimo(), a.busca),
  },
  {
    nome: "equipe",
    descricao: "Pessoas da equipe e seus cargos. Use para trocar um responsavel_id pelo nome.",
    rota: "/mimo/equipe",
    executar: async () => (await listarEquipeMimo()).membros,
  },
  {
    nome: "feedbacks",
    descricao: "Feedbacks mais recentes sobre o painel.",
    rota: "/mimo/feedbacks",
    executar: async () =>
      (await listarFeedbacksMimo({ data: { cursor: null } })).feedbacks.map((f) => ({
        ...f,
        anexos: undefined,
      })),
  },
];

export const consultasDoPapel = (papel: PapelMimo) =>
  CONSULTAS_MIMUS.filter((c) => podeAbrirPagina(papel, c.rota));

export const ferramentaDaConsulta = (c: ConsultaMimus): Anthropic.Tool => ({
  name: c.nome,
  description: c.descricao,
  input_schema: {
    type: "object",
    properties: c.campos ?? {},
    required: c.obrigatorios ?? [],
    additionalProperties: false,
  },
});

export const MAXIMO_TEXTO_CONSULTA = 40_000;
const real = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Query result as JSON for the model: money and percentages already formatted, long lists cut with a notice. */
export function textoDaConsulta(valor: unknown, centavos: string[] = []) {
  const montar = (limite: number) => {
    const visitar = (v: unknown, chave = ""): unknown => {
      if (typeof v === "number") {
        if (centavos.includes(chave)) return real(v);
        return chave.endsWith("Bps") ? `${v / 100}%` : v;
      }
      if (Array.isArray(v)) {
        const itens = v.slice(0, limite).map((i) => visitar(i));
        return v.length > limite
          ? [...itens, `(lista cortada: mostrados ${limite} de ${v.length})`]
          : itens;
      }
      if (v && typeof v === "object")
        return Object.fromEntries(Object.entries(v).map(([k, i]) => [k, visitar(i, k)]));
      return v;
    };
    return JSON.stringify(visitar(valor)) ?? "null";
  };
  for (const limite of [100, 40, 15]) {
    const pronto = montar(limite);
    if (pronto.length <= MAXIMO_TEXTO_CONSULTA) return pronto;
  }
  return `${montar(5).slice(0, MAXIMO_TEXTO_CONSULTA)} (resultado cortado: refine o filtro)`;
}
