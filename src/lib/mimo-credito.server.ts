import { z } from "zod";
import type { ConfigOmie } from "./mimo-omie.server";
import { hojeSaoPaulo, normalizarTitulos } from "./mimo-inadimplencia";
import {
  LIMITES_INADIMPLENCIA,
  SemRegistros,
  chamarOmie,
  fetchOmie,
  pausar,
  type DependenciasOmie,
} from "./mimo-inadimplencia.server";
import {
  apenasDigitos,
  calcularCredito,
  clienteCreditoOmieSchema,
  mascararDocumento,
  type ClienteCreditoOmie,
  type ResultadoCredito,
} from "./mimo-credito";

/** Até 5 páginas × 500 títulos em aberto de um único cliente. */
const MAX_PAGINAS_TITULOS = 5;

const clientesSchema = z.object({ clientes_cadastro: z.array(z.unknown()).nullish() });
const titulosSchema = z.object({
  total_de_paginas: z.number().int().nonnegative(),
  conta_receber_cadastro: z.array(z.unknown()).nullish(),
});

export type RespostaCreditoOmie =
  { encontrado: false } | { encontrado: true; resultado: ResultadoCredito };

/** Procura o cliente pelo documento; o Omie guarda o CNPJ/CPF com máscara, então tenta os dois formatos. */
async function buscarCliente(
  cfg: ConfigOmie,
  digitos: string,
  fetcher: typeof fetch,
  esperar: (ms: number) => Promise<void>,
): Promise<ClienteCreditoOmie | null> {
  const formatos = [mascararDocumento(digitos), digitos];
  for (const [i, cnpj_cpf] of formatos.entries()) {
    if (i > 0) await esperar(LIMITES_INADIMPLENCIA.pausaMs);
    let bruto: unknown;
    try {
      bruto = await chamarOmie(
        cfg,
        "geral/clientes/",
        "ListarClientes",
        { pagina: 1, registros_por_pagina: 50, clientesFiltro: { cnpj_cpf } },
        fetcher,
      );
    } catch (erro) {
      if (erro instanceof SemRegistros) continue;
      throw erro;
    }
    const envelope = clientesSchema.safeParse(bruto);
    if (!envelope.success)
      throw Error("O Omie retornou um formato inesperado na consulta do cliente.");
    const clientes = (envelope.data.clientes_cadastro ?? [])
      .map((c) => clienteCreditoOmieSchema.safeParse(c))
      .flatMap((r) => (r.success ? [r.data] : []))
      // O filtro do Omie pode casar por trecho: só vale o documento idêntico.
      .filter((c) => apenasDigitos(c.cnpj_cpf ?? "") === digitos);
    const ativo = clientes.find((c) => !c.inativo) ?? clientes[0];
    if (ativo) return ativo;
  }
  return null;
}

async function listarTitulosEmAberto(
  cfg: ConfigOmie,
  cliente: number,
  fetcher: typeof fetch,
  esperar: (ms: number) => Promise<void>,
) {
  const registros: unknown[] = [];
  let totalPaginas = 1;
  for (let pagina = 1; pagina <= totalPaginas; pagina++) {
    await esperar(LIMITES_INADIMPLENCIA.pausaMs);
    let bruto: unknown;
    try {
      bruto = await chamarOmie(
        cfg,
        "financas/contareceber/",
        "ListarContasReceber",
        {
          pagina,
          registros_por_pagina: LIMITES_INADIMPLENCIA.registrosPorPagina,
          apenas_importado_api: "N",
          filtrar_cliente: cliente,
          filtrar_apenas_titulos_em_aberto: "S",
        },
        fetcher,
      );
    } catch (erro) {
      if (erro instanceof SemRegistros && pagina === 1) return [];
      throw erro;
    }
    const envelope = titulosSchema.safeParse(bruto);
    if (!envelope.success)
      throw Error("O Omie retornou um formato inesperado na lista de contas a receber.");
    if (pagina === 1) {
      totalPaginas = envelope.data.total_de_paginas;
      if (totalPaginas > MAX_PAGINAS_TITULOS)
        throw Error(
          "Este cliente tem títulos em aberto acima do limite desta consulta. Confira diretamente no Omie.",
        );
    }
    registros.push(...(envelope.data.conta_receber_cadastro ?? []));
  }
  return registros;
}

/**
 * Consulta de crédito de um cliente no Omie (somente leitura): cadastro (limite e bloqueio)
 * e títulos a receber em aberto. Nada é criado, alterado nem consultado em birôs de crédito.
 */
export async function consultarCreditoOmie(
  cfg: ConfigOmie,
  documento: string,
  deps: DependenciasOmie = {},
): Promise<RespostaCreditoOmie> {
  const fetcher = deps.fetcher ?? fetchOmie;
  const esperar = deps.esperar ?? pausar;
  const agora = deps.agora ?? new Date();
  const digitos = apenasDigitos(documento);
  const cliente = await buscarCliente(cfg, digitos, fetcher, esperar);
  if (!cliente) return { encontrado: false };
  const registros = await listarTitulosEmAberto(cfg, cliente.codigo_cliente_omie, fetcher, esperar);
  const { titulos, invalidos } = normalizarTitulos(registros);
  if (registros.length && !titulos.length)
    throw Error(
      "O Omie retornou títulos sem os campos necessários (vencimento, valor, cliente ou status). Nenhum valor foi calculado.",
    );
  return {
    encontrado: true,
    resultado: calcularCredito(
      cliente,
      titulos,
      invalidos,
      hojeSaoPaulo(agora),
      agora.toISOString(),
    ),
  };
}
