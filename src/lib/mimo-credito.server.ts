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

type Ctx = { cfg: ConfigOmie; fetcher: typeof fetch; esperar: (ms: number) => Promise<void> };
/** Uma pausa antes de cada chamada depois da primeira, para respeitar o limite do Omie. */
function chamador({ cfg, fetcher, esperar }: Ctx) {
  let primeira = true;
  return async (...[endpoint, call, param]: [
    Parameters<typeof chamarOmie>[1],
    Parameters<typeof chamarOmie>[2],
    object,
  ]) => {
    if (!primeira) await esperar(LIMITES_INADIMPLENCIA.pausaMs);
    primeira = false;
    return chamarOmie(cfg, endpoint, call, param, fetcher);
  };
}
type Chamar = ReturnType<typeof chamador>;

/** Cadastro pelo filtro de documento. O Omie guarda o CNPJ/CPF com máscara, então tenta os dois formatos. */
async function clientePeloCadastro(chamar: Chamar, digitos: string) {
  for (const cnpj_cpf of [mascararDocumento(digitos), digitos]) {
    let bruto: unknown;
    try {
      bruto = await chamar("geral/clientes/", "ListarClientes", {
        pagina: 1,
        registros_por_pagina: 50,
        apenas_importado_api: "N",
        clientesFiltro: { cnpj_cpf },
      });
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

/** Títulos em aberto, por código do cliente ou direto pelo documento. Lista vazia quando o Omie não tem registros. */
async function titulosEmAberto(
  chamar: Chamar,
  filtro: { filtrar_cliente: number } | { filtrar_por_cpf_cnpj: string },
) {
  const registros: unknown[] = [];
  let totalPaginas = 1;
  for (let pagina = 1; pagina <= totalPaginas; pagina++) {
    let bruto: unknown;
    try {
      bruto = await chamar("financas/contareceber/", "ListarContasReceber", {
        pagina,
        registros_por_pagina: LIMITES_INADIMPLENCIA.registrosPorPagina,
        apenas_importado_api: "N",
        filtrar_apenas_titulos_em_aberto: "S",
        ...filtro,
      });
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
 * Segundo caminho, quando o filtro do cadastro não acha ninguém: procura os títulos em aberto
 * direto pelo documento e lê o cadastro pelo código do cliente desses títulos. Só aceita o
 * cadastro cujo documento é idêntico ao consultado.
 */
async function clientePelosTitulos(chamar: Chamar, digitos: string) {
  for (const filtrar_por_cpf_cnpj of [mascararDocumento(digitos), digitos]) {
    let registros: unknown[];
    try {
      registros = await titulosEmAberto(chamar, { filtrar_por_cpf_cnpj });
    } catch (erro) {
      // O Omie recusa o filtro quando o documento não tem cadastro: é "não encontrado", não falha.
      if (erro instanceof Error && /nenhum cliente cadastrado/i.test(erro.message)) continue;
      throw erro;
    }
    const codigos = [...new Set(normalizarTitulos(registros).titulos.map((t) => t.cliente))];
    for (const codigo_cliente_omie of codigos.slice(0, 3)) {
      let bruto: unknown;
      try {
        bruto = await chamar("geral/clientes/", "ConsultarCliente", { codigo_cliente_omie });
      } catch (erro) {
        if (erro instanceof SemRegistros) continue;
        throw erro;
      }
      const cliente = clienteCreditoOmieSchema.safeParse(bruto);
      if (cliente.success && apenasDigitos(cliente.data.cnpj_cpf ?? "") === digitos)
        return { cliente: cliente.data, registros };
    }
  }
  return null;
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
  const agora = deps.agora ?? new Date();
  const chamar = chamador({
    cfg,
    fetcher: deps.fetcher ?? fetchOmie,
    esperar: deps.esperar ?? pausar,
  });
  const digitos = apenasDigitos(documento);
  let cliente: ClienteCreditoOmie | null = await clientePeloCadastro(chamar, digitos);
  let registros: unknown[];
  if (cliente) {
    registros = await titulosEmAberto(chamar, { filtrar_cliente: cliente.codigo_cliente_omie });
  } else {
    const achado = await clientePelosTitulos(chamar, digitos);
    if (!achado) return { encontrado: false };
    cliente = achado.cliente;
    registros = achado.registros;
  }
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
