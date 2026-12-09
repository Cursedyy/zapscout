import { z } from "zod";
import type { ConfigOmie } from "./mimo-omie.server";
import {
  SemRegistros,
  chamarOmie,
  fetchOmie,
  listarContasReceberOmie,
  pausar,
  type ChamadaOmie,
  type EndpointOmie,
} from "./mimo-inadimplencia.server";
import {
  periodoRepresentantesSchema,
  type PeriodoRepresentantes,
} from "./mimo-representantes-comerciais";
import {
  normalizarNotasComissao,
  normalizarPedidosComissao,
  normalizarTitulosComissao,
  normalizarVendedoresOmie,
  type DadosOmieComissoes,
} from "./mimo-representantes-comissoes-nf";

/**
 * Dados do Omie para a aba Clientes e comissões. SOMENTE CONSULTA, pela porta `chamarOmie`
 * (lista de chamadas permitidas): ListarNF, ListarPedidos, ListarContasReceber e ListarVendedores.
 */
export const LIMITES_COMISSOES_NF = {
  porPagina: 100,
  /** 50 × 100 = até 5.000 notas ou pedidos no período. */
  maxPaginas: 50,
  pausaMs: 400,
};

export type DependenciasComissoesNf = {
  fetcher?: typeof fetch;
  esperar?: (ms: number) => Promise<void>;
  agora?: Date;
};

const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const envelope = (lista: string) =>
  z
    .object({
      total_de_paginas: z.number().int().nonnegative(),
      total_de_registros: z.number().int().optional(),
    })
    .and(z.object({ [lista]: z.array(z.unknown()).nullish() }));

/** Lê todas as páginas de uma listagem, recusando períodos grandes ou lista que muda. */
async function paginas(
  cfg: ConfigOmie,
  deps: Required<Pick<DependenciasComissoesNf, "fetcher" | "esperar">>,
  endpoint: EndpointOmie,
  call: ChamadaOmie,
  lista: string,
  nome: string,
  param: Record<string, unknown>,
) {
  const out: unknown[] = [];
  let total = 1;
  for (let pagina = 1; pagina <= total; pagina++) {
    if (pagina > 1) await deps.esperar(LIMITES_COMISSOES_NF.pausaMs);
    let bruto: unknown;
    try {
      bruto = await chamarOmie(cfg, endpoint, call, { pagina, ...param }, deps.fetcher);
    } catch (e) {
      if (e instanceof SemRegistros && pagina === 1) return out;
      if (e instanceof SemRegistros)
        throw Error(`A lista de ${nome} mudou durante a leitura. Consulte novamente.`);
      throw e;
    }
    const r = envelope(lista).safeParse(bruto);
    if (!r.success) throw Error(`O Omie retornou um formato inesperado na lista de ${nome}.`);
    if (pagina === 1) {
      total = r.data.total_de_paginas;
      if (total > LIMITES_COMISSOES_NF.maxPaginas)
        throw Error(
          `O Omie tem mais de ${(LIMITES_COMISSOES_NF.maxPaginas * LIMITES_COMISSOES_NF.porPagina).toLocaleString("pt-BR")} ${nome} no período. Reduza o período. Nenhum valor foi calculado.`,
        );
    } else if (r.data.total_de_paginas !== total)
      throw Error(`A lista de ${nome} mudou durante a leitura. Consulte novamente.`);
    out.push(...(((r.data as Record<string, unknown>)[lista] as unknown[] | null) ?? []));
  }
  return out;
}

export async function consultarComissoesNfOmie(
  cfg: ConfigOmie,
  periodoBruto: PeriodoRepresentantes,
  depsEntrada: DependenciasComissoesNf = {},
): Promise<DadosOmieComissoes> {
  const periodo = periodoRepresentantesSchema.parse(periodoBruto);
  const deps = {
    fetcher: depsEntrada.fetcher ?? fetchOmie,
    esperar: depsEntrada.esperar ?? pausar,
  };
  const de = dataBr(periodo.de),
    ate = dataBr(periodo.ate);
  const registrosNotas = await paginas(
    cfg,
    deps,
    "produtos/nfconsultar/",
    "ListarNF",
    "nfCadastro",
    "notas fiscais",
    {
      registros_por_pagina: LIMITES_COMISSOES_NF.porPagina,
      apenas_importado_api: "N",
      dEmiInicial: de,
      dEmiFinal: ate,
      tpNF: "1",
      filtrar_por_status: "N",
      cApenasResumo: "S",
    },
  );
  const { notas, invalidas } = normalizarNotasComissao(registrosNotas, periodo);
  if (registrosNotas.length && invalidas === registrosNotas.length)
    throw Error(
      "O Omie retornou notas fiscais sem os campos necessários. Nenhum valor foi calculado.",
    );
  await deps.esperar(LIMITES_COMISSOES_NF.pausaMs);
  const registrosPedidos = await paginas(
    cfg,
    deps,
    "produtos/pedido/",
    "ListarPedidos",
    "pedido_venda_produto",
    "pedidos",
    {
      registros_por_pagina: LIMITES_COMISSOES_NF.porPagina,
      apenas_importado_api: "N",
      apenas_resumo: "S",
      data_faturamento_de: de,
      data_faturamento_ate: ate,
    },
  );
  await deps.esperar(LIMITES_COMISSOES_NF.pausaMs);
  const registrosTitulos = await listarContasReceberOmie(cfg, deps);
  await deps.esperar(LIMITES_COMISSOES_NF.pausaMs);
  const registrosVendedores = await paginas(
    cfg,
    deps,
    "geral/vendedores/",
    "ListarVendedores",
    "cadastro",
    "vendedores",
    { registros_por_pagina: 100, apenas_importado_api: "N" },
  );

  // Só os títulos das NF do período (a lista de contas a receber é da empresa toda).
  const chaves = new Set(notas.map((n) => n.chave).filter(Boolean));
  const pedidosNf = new Set(notas.map((n) => `${n.pedido}:${n.numero}`));
  const titulos = normalizarTitulosComissao(registrosTitulos).filter(
    (t) => (t.chave && chaves.has(t.chave)) || (!t.chave && pedidosNf.has(`${t.pedido}:${t.nf}`)),
  );
  const idsPedidos = new Set(notas.map((n) => n.pedido));
  const pedidos = normalizarPedidosComissao(registrosPedidos).filter((p) => idsPedidos.has(p.id));

  const avisos: string[] = [];
  if (invalidas)
    avisos.push(
      `${invalidas} nota(s) sem campos obrigatórios válidos foram ignoradas. Confira-as no Omie.`,
    );
  return {
    periodo,
    geradoEm: (depsEntrada.agora ?? new Date()).toISOString(),
    notas,
    pedidos,
    titulos,
    vendedores: normalizarVendedoresOmie(registrosVendedores),
    avisos,
  };
}
