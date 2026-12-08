import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { decideAnaliseCredito, veAnaliseCredito } from "./mimo-acesso";
import type { AcessoCredito } from "./mimo-credito-historico.server";
import {
  DECISOES_CREDITO,
  mensagemErroCredito,
  migracaoCreditoAusente,
} from "./mimo-credito-historico";
import {
  MIGRACAO_SOLICITACOES_PENDENTE,
  atenderSolicitacaoSchema,
  solicitarCreditoSchema,
  type SolicitacaoCredito,
} from "./mimo-credito-solicitacoes";

type Db = SupabaseClient;

export type ListaSolicitacoes =
  { pendente: true; mensagem: string } | { pendente: false; solicitacoes: SolicitacaoCredito[] };

const linhaSchema = z.object({
  id: z.string(),
  cliente_nome: z.string(),
  contato: z.string(),
  valor_centavos: z.coerce.number(),
  solicitado_por_nome: z.string(),
  criado_em: z.string(),
  analise_id: z.string().nullable(),
  encerrada_motivo: z.string().nullable(),
});
const resultadoSchema = z.object({
  id: z.string(),
  decisao: z.enum(DECISOES_CREDITO),
  limite_centavos: z.coerce.number().nullable(),
  condicao: z.string().nullable(),
  anulada_em: z.string().nullable(),
});

function exigirAcesso(a: AcessoCredito) {
  if (!veAnaliseCredito(a.papel))
    throw Error("Acesso exclusivo à administração, gestão, administrativo e vendedores.");
}

export async function listarSolicitacoes(
  db: Db,
  admin: Db,
  a: AcessoCredito,
): Promise<ListaSolicitacoes> {
  exigirAcesso(a);
  let consulta = db
    .from("mimo_credito_solicitacoes")
    .select(
      "id,cliente_nome,contato,valor_centavos,solicitado_por_nome,criado_em,analise_id,encerrada_motivo",
    )
    .eq("empresa_id", a.empresaId);
  if (!decideAnaliseCredito(a.papel)) consulta = consulta.eq("solicitado_por", a.usuarioId);
  const r = await consulta.order("criado_em", { ascending: false }).limit(200);
  if (r.error) {
    if (migracaoCreditoAusente(r.error))
      return { pendente: true, mensagem: MIGRACAO_SOLICITACOES_PENDENTE };
    throw Error("Não foi possível carregar os pedidos de análise.");
  }
  const linhas = z.array(linhaSchema).parse(r.data ?? []);
  const ids = linhas.flatMap((l) => (l.analise_id ? [l.analise_id] : []));
  // O vendedor não lê o histórico: o servidor devolve só o resultado das análises dos pedidos dele.
  const an = ids.length
    ? await admin
        .from("mimo_analises_credito_situacao")
        .select("id,decisao,limite_centavos,condicao,anulada_em")
        .eq("empresa_id", a.empresaId)
        .in("id", ids)
    : { data: [], error: null };
  if (an.error) throw Error("Não foi possível carregar os pedidos de análise.");
  const resultados = new Map(
    z
      .array(resultadoSchema)
      .parse(an.data ?? [])
      .map((x) => [x.id, x]),
  );
  return {
    pendente: false,
    solicitacoes: linhas.map((l) => {
      const x = l.analise_id ? resultados.get(l.analise_id) : undefined;
      return {
        ...l,
        resultado: x
          ? {
              decisao: x.decisao,
              limite_centavos: x.limite_centavos,
              condicao: x.condicao,
              anulada: !!x.anulada_em,
            }
          : null,
      };
    }),
  };
}

function falha(erro: { code?: string; message?: string }, padrao: string): never {
  if (migracaoCreditoAusente(erro)) throw Error(MIGRACAO_SOLICITACOES_PENDENTE);
  throw Error(mensagemErroCredito(erro.message, padrao));
}

export async function solicitarCredito(
  admin: Db,
  a: AcessoCredito,
  entrada: z.input<typeof solicitarCreditoSchema>,
) {
  exigirAcesso(a);
  const d = solicitarCreditoSchema.parse(entrada);
  const r = await admin.rpc("mimo_credito_solicitar", {
    _empresa: a.empresaId,
    _ator: a.usuarioId,
    _id: d.id,
    _cliente_nome: d.clienteNome,
    _contato: d.contato,
    _valor: d.valor,
  });
  if (r.error) falha(r.error, "Não foi possível enviar o pedido de análise.");
  return { ok: true };
}

export async function atenderSolicitacao(
  admin: Db,
  a: AcessoCredito,
  entrada: z.input<typeof atenderSolicitacaoSchema>,
) {
  if (!decideAnaliseCredito(a.papel)) throw Error("Só o financeiro atende pedidos de análise.");
  const d = atenderSolicitacaoSchema.parse(entrada);
  const r = await admin.rpc("mimo_credito_solicitacao_atender", {
    _empresa: a.empresaId,
    _ator: a.usuarioId,
    _id: d.id,
    _analise: d.analiseId,
    _motivo: d.motivo,
  });
  if (r.error) falha(r.error, "Não foi possível atualizar o pedido de análise.");
  return { ok: true };
}
