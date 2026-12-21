import { z } from "zod";
import type { ConfigOmie } from "./mimo-omie.server";
import { chamarOmie, fetchOmie, pausar, SemRegistros } from "./mimo-inadimplencia.server";
import { montarEstoque, type ReferenciaVendaDireta } from "./mimo-estoque";

/**
 * Posição de estoque lida do Omie. SOMENTE CONSULTA: uma única chamada permitida,
 * estoque/consulta ListarPosEstoque, pela mesma porta `chamarOmie` dos demais relatórios.
 */
export const LIMITES_ESTOQUE_OMIE = {
  registrosPorPagina: 500,
  /** 20 páginas × 500 = até 10.000 produtos cadastrados. */
  maxPaginas: 20,
  pausaMs: 400,
  orcamentoMs: 45_000,
};

/**
 * Local de estoque lido no Omie: EXPEDIÇÃO BMK - SÃO PAULO (Itapevi), desde 21/12/2026; antes
 * era a EXPEDIÇÃO PELOTAS (3997323602). O local padrão do Omie (código 0) é a
 * EXPEDIÇÃO TRIADLOG CURITIBA, inativa desde 18/10/2026 e sem uso pela MiMo.
 * Pode ser trocado pelo segredo MIMO_OMIE_LOCAL_ESTOQUE (código numérico do local).
 */
export const LOCAL_ESTOQUE_SAO_PAULO = 4154945603;

export function localEstoqueOmie(valor = process.env.MIMO_OMIE_LOCAL_ESTOQUE) {
  const n = Number(valor?.trim());
  return Number.isSafeInteger(n) && n > 0 ? n : LOCAL_ESTOQUE_SAO_PAULO;
}

const pagina = z.object({
  nPagina: z.number().int().positive(),
  nTotPaginas: z.number().int().nonnegative(),
  nTotRegistros: z.number().int().nonnegative(),
  produtos: z.array(z.unknown()),
});

function diagnosticoEnvelope(bruto: unknown, erro: z.ZodError) {
  const campos = [...new Set(erro.issues.map((issue) => issue.path.join(".") || "envelope"))]
    .slice(0, 8)
    .join(", ");
  const chaves =
    bruto !== null && typeof bruto === "object" && !Array.isArray(bruto)
      ? Object.keys(bruto).slice(0, 12).join(", ") || "nenhuma"
      : "não é um objeto";
  return `Campos ausentes ou inválidos: ${campos}. Chaves recebidas: ${chaves}.`.slice(0, 300);
}

type Deps = {
  fetcher?: typeof fetch;
  esperar?: (ms: number) => Promise<void>;
  relogio?: () => number;
};

export async function consultarEstoqueOmie(
  cfg: ConfigOmie,
  dataIso: string,
  referencia: ReferenciaVendaDireta[],
  deps: Deps & { localEstoque?: number } = {},
) {
  const localEstoque = deps.localEstoque ?? localEstoqueOmie();
  const fetcher = deps.fetcher ?? fetchOmie;
  const esperar = deps.esperar ?? pausar;
  const relogio = deps.relogio ?? Date.now;
  const inicio = relogio();
  const registros: unknown[] = [];
  let total = 1;
  let totalRegistros = 0;
  let mensagemSemRegistros: string | null = null;
  for (let n = 1; n <= total; n++) {
    if (relogio() - inicio > LIMITES_ESTOQUE_OMIE.orcamentoMs)
      throw Error(
        "O Omie demorou demais para responder a posição de estoque. Tente novamente em instantes.",
      );
    if (n > 1) await esperar(LIMITES_ESTOQUE_OMIE.pausaMs);
    let bruto: unknown;
    try {
      bruto = await chamarOmie(
        cfg,
        "estoque/consulta/",
        "ListarPosEstoque",
        {
          nPagina: n,
          nRegPorPagina: LIMITES_ESTOQUE_OMIE.registrosPorPagina,
          dDataPosicao: dataIso.split("-").reverse().join("/"),
          // A posição precisa incluir produtos sem movimento na data: eles ainda podem ter saldo.
          cExibeTodos: "S",
          codigo_local_estoque: localEstoque,
        },
        fetcher,
      );
    } catch (erro) {
      if (erro instanceof SemRegistros && n === 1) {
        mensagemSemRegistros = erro.message;
        total = 0;
        break;
      }
      throw erro;
    }
    const validacao = pagina.safeParse(bruto);
    if (!validacao.success)
      throw Error(
        `O Omie respondeu num formato inesperado na posição de estoque. ${diagnosticoEnvelope(bruto, validacao.error)} Nenhum valor foi calculado.`,
      );
    const r = validacao.data;
    if (r.nPagina !== n)
      throw Error(
        "O Omie respondeu uma página de estoque diferente da solicitada. Consulte novamente.",
      );
    total = r.nTotPaginas;
    if (n === 1) totalRegistros = r.nTotRegistros;
    else if (r.nTotRegistros !== totalRegistros)
      throw Error("A posição de estoque mudou durante a leitura. Consulte novamente.");
    if (total > LIMITES_ESTOQUE_OMIE.maxPaginas)
      throw Error(
        "A posição de estoque do Omie tem produtos demais para esta consulta. Nenhum valor foi calculado.",
      );
    registros.push(...r.produtos);
  }
  const estoque = montarEstoque(registros, referencia);
  if (registros.length && estoque.invalidos === registros.length)
    throw Error(
      "O Omie retornou a posição de estoque sem os campos necessários. Nenhum valor foi calculado.",
    );
  return {
    ...estoque,
    data: dataIso,
    localEstoque,
    lidos: registros.length,
    tabela: referencia.length,
    omie: {
      situacao: mensagemSemRegistros
        ? ("sem_registros" as const)
        : registros.length === 0
          ? ("lista_vazia" as const)
          : ("com_registros" as const),
      mensagem: mensagemSemRegistros,
      totalRegistros: mensagemSemRegistros ? null : totalRegistros,
      totalPaginas: mensagemSemRegistros ? null : total,
    },
  };
}
