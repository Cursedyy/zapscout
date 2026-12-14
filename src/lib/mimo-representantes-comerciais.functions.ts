import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database, Json } from "@/integrations/supabase/types";
import {
  STATUS_FATURADOS,
  calcularDesempenho,
  clienteRepresentanteSchema,
  importacaoRepresentantesSchema,
  periodoRepresentantesSchema,
  podeGerenciarRepresentantesComerciais,
  representanteComercialSchema,
  type ClienteRepresentante,
  type HistoricoRepresentanteComercial,
  type PedidoFaturadoRep,
  type RepresentanteComercial,
  type TerritorioRepresentante,
  type UnidadeCarteiraRep,
} from "./mimo-representantes-comerciais";
import type { RespostaFaturamentoOmie, UnidadeManualOmie } from "./mimo-representantes-omie";
import {
  excluirSubregiaoSchema,
  subregiaoSchema,
  unidadeSubregiaoSchema,
  type SubregiaoRep,
  type UnidadeSubregiao,
} from "./mimo-representantes-subregioes";
import { SUBREGIOES_SP } from "./mimo-subregioes-sp";
import { contaNasVendas } from "./mimo-pedido";
import {
  lancamentoComissaoNfSchema,
  vinculoVendedorSchema,
  type LancamentoComissaoNf,
  type RespostaOmieComissoes,
  type VinculoVendedorOmie,
} from "./mimo-representantes-comissoes-nf";

export const MENSAGEM_OMIE_INDISPONIVEL_REPRESENTANTES =
  "Integração Omie indisponível: as credenciais do Omie da MiMo não estão configuradas no servidor. O faturamento por representante não pode ser calculado; solicite a configuração à administração.";

type Table<R> = { Row: R; Insert: Partial<R>; Update: Partial<R>; Relationships: [] };
type Rpc = { Args: { _empresa: string; _dados: Json }; Returns: Json };
type RepDB = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      mimo_rep_comerciais: Table<RepresentanteComercial>;
      mimo_rep_comerciais_territorios: Table<TerritorioRepresentante>;
      mimo_rep_comerciais_clientes: Table<ClienteRepresentante>;
      mimo_rep_comerciais_historico: Table<HistoricoRepresentanteComercial>;
      mimo_rep_comerciais_vendedores_omie: Table<VinculoVendedorOmie & { empresa_id: string }>;
      mimo_rep_comissoes_nf: Table<LancamentoComissaoNf & { empresa_id: string }>;
      mimo_rep_comerciais_subregioes: Table<SubregiaoRep>;
      mimo_rep_comerciais_unidades_subregiao: Table<UnidadeSubregiao>;
    };
    Functions: Database["public"]["Functions"] & {
      mimo_rep_comercial_salvar: Rpc;
      mimo_rep_comerciais_importar: Rpc;
      mimo_rep_comercial_cliente: Rpc;
      mimo_rep_vendedor_omie: Rpc;
      mimo_rep_comissao_nf_salvar: Rpc;
      mimo_rep_subregiao_salvar: Rpc;
      mimo_rep_subregiao_excluir: Rpc;
      mimo_rep_unidade_subregiao: Rpc;
    };
  };
};
const repDb = (c: unknown) => c as SupabaseClient<RepDB>;

const LIMITE = 20000;
const PAGINA = 1000;

/** Lê todas as páginas; recusa resultado incompleto ou acima do limite. */
async function paginar<T>(
  ler: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  erro: string,
): Promise<T[]> {
  const out: T[] = [];
  for (let n = 0; ; n += PAGINA) {
    const { data, error } = await ler(n, n + PAGINA - 1);
    if (error || !data) erroRpc(error as { message?: string; code?: string } | null, erro);
    out.push(...data);
    if (out.length > LIMITE) throw Error(`${erro} Mais de ${LIMITE} registros; reduza o período.`);
    if (data.length < PAGINA) return out;
  }
}

/** Erro do banco antes da migração ser aplicada: mensagem clara em vez de falha genérica. */
function semTabela(e: unknown) {
  const code = (e as { code?: string } | null)?.code;
  return code === "42P01" || code === "PGRST205" || code === "42883" || code === "PGRST202";
}

async function exigirGestao(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const a = await exigirMimo(context.supabase, context.userId);
  if (!podeGerenciarRepresentantesComerciais(a.papel)) throw Error("Acesso negado.");
  return a;
}

/** Mensagens das RPCs (sem acento no SQL) apresentadas ao usuário. */
function erroRpc(e: { message?: string; code?: string } | null, padrao: string): never {
  if (semTabela(e))
    throw Error(
      "Representantes comerciais ainda não estão habilitados no banco (migração pendente).",
    );
  const m = e?.message ?? "";
  const conhecidas: [RegExp, string][] = [
    [/Acesso negado/, "Acesso negado."],
    [/alterad[oa] por outra pessoa/, "O cadastro mudou. Atualize e reabra antes de salvar."],
    [/Ja existe representante/, "Já existe representante com este nome."],
    [
      /UF (\w\w) ja tem representante principal \((.*)\)/,
      "UF $1 já tem representante principal ($2). Torne-o secundário antes.",
    ],
    [/mais de um principal/, "Uma UF tem mais de um representante principal."],
    [/inativo/, "Representante indisponível ou inativo."],
    [/ja segue o representante da UF/, "O cliente já segue o representante da UF."],
    [/Unidade indisponivel/, "Unidade da carteira indisponível."],
    [/motivo/, "Informe o motivo da alteração."],
    [/Lancamento alterado/, "Esta NF foi alterada por outra pessoa. Atualize antes de salvar."],
    [/Entrega antes do carregamento/, "A entrega não pode ser antes do carregamento."],
    [/Cidade ja esta em outra sub-regiao \((.*)\)/, "Cidade já está em outra sub-região ($1)."],
    [/Cidade repetida/, "Cidade repetida na sub-região."],
    [/Ja existe sub-regiao/, "Já existe sub-região com este nome nesta UF."],
    [/Sub-regiao de outra UF/, "A sub-região é de outra UF."],
    [/Sub-regiao indisponivel/, "Sub-região indisponível. Atualize a página."],
  ];
  for (const [re, msg] of conhecidas) {
    const r = re.exec(m);
    if (r) throw Error(msg.replace("$1", r[1] ?? "").replace("$2", r[2] ?? ""));
  }
  throw Error(padrao);
}

async function carregarBase(supabase: SupabaseClient<Database>, empresaId: string) {
  const db = repDb(supabase);
  const [reps, territorios, clientes] = await Promise.all([
    db
      .from("mimo_rep_comerciais")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("nome")
      .limit(1000),
    db
      .from("mimo_rep_comerciais_territorios")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("uf")
      .limit(5000),
    paginar(
      (de, ate) =>
        db
          .from("mimo_rep_comerciais_clientes")
          .select("*")
          .eq("empresa_id", empresaId)
          .order("unidade_id")
          .range(de, ate),
      "Não foi possível carregar as atribuições.",
    ),
  ]);
  for (const r of [reps, territorios])
    if (r.error) erroRpc(r.error, "Não foi possível carregar os representantes.");
  const unidades = await paginar<UnidadeCarteiraRep>(
    (de, ate) =>
      supabase
        .from("mimo_carteira_unidades")
        .select("id,nome,cidade,uf,cnpj")
        .eq("empresa_id", empresaId)
        .order("id")
        .range(de, ate),
    "Não foi possível carregar a carteira.",
  );
  return {
    representantes: reps.data ?? [],
    territorios: territorios.data ?? [],
    clientes,
    unidades,
    ...(await carregarSubregioes(supabase, empresaId)),
  };
}

const MENSAGEM_SUBREGIOES_PENDENTE =
  "Sub-regiões ainda não estão habilitadas no banco (migração mimo-representantes-subregioes.sql pendente).";

/** Sub-regiões e zonas das unidades; antes da migração, listas vazias e aviso na tela. */
async function carregarSubregioes(supabase: SupabaseClient<Database>, empresaId: string) {
  const db = repDb(supabase);
  const subs = await db
    .from("mimo_rep_comerciais_subregioes")
    .select("*")
    .eq("empresa_id", empresaId)
    .order("uf")
    .order("nome")
    .limit(2000);
  if (subs.error && semTabela(subs.error))
    return { subregioesDisponivel: false, subregioes: [], unidadesSubregiao: [] };
  if (subs.error) erroRpc(subs.error, "Não foi possível carregar as sub-regiões.");
  const unidadesSubregiao = await paginar<UnidadeSubregiao>(
    (de, ate) =>
      db
        .from("mimo_rep_comerciais_unidades_subregiao")
        .select("*")
        .eq("empresa_id", empresaId)
        .order("unidade_id")
        .range(de, ate),
    "Não foi possível carregar as zonas das unidades.",
  );
  return { subregioesDisponivel: true, subregioes: subs.data ?? [], unidadesSubregiao };
}

/** RPC de sub-região: sem a migração, mensagem própria em vez da genérica de representantes. */
async function rpcSubregiao(
  supabase: SupabaseClient<Database>,
  nome: "mimo_rep_subregiao_salvar" | "mimo_rep_subregiao_excluir" | "mimo_rep_unidade_subregiao",
  empresaId: string,
  dados: unknown,
) {
  const r = await repDb(supabase).rpc(nome, { _empresa: empresaId, _dados: dados as Json });
  if (r.error && semTabela(r.error)) throw Error(MENSAGEM_SUBREGIOES_PENDENTE);
  if (r.error) erroRpc(r.error, "Não foi possível salvar a sub-região.");
  return r.data;
}

export const salvarSubregiaoRepresentantes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => subregiaoSchema.parse(v))
  .handler(async ({ context, data }) => {
    const a = await exigirGestao(context);
    return rpcSubregiao(context.supabase, "mimo_rep_subregiao_salvar", a.empresaId, data);
  });

export const excluirSubregiaoRepresentantes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => excluirSubregiaoSchema.parse(v))
  .handler(async ({ context, data }) => {
    const a = await exigirGestao(context);
    return rpcSubregiao(context.supabase, "mimo_rep_subregiao_excluir", a.empresaId, data);
  });

export const definirSubregiaoUnidade = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => unidadeSubregiaoSchema.parse(v))
  .handler(async ({ context, data }) => {
    const a = await exigirGestao(context);
    return rpcSubregiao(context.supabase, "mimo_rep_unidade_subregiao", a.empresaId, data);
  });

/**
 * Cria as sub-regiões do mapa de SP (DDD 11–19 e as 5 zonas da capital) que ainda não existem.
 * Não mexe nas que já existem (mesmo nome); sem representante definido.
 */
export const carregarModeloSubregioesSp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const a = await exigirGestao(context);
    const atuais = await carregarSubregioes(context.supabase, a.empresaId);
    if (!atuais.subregioesDisponivel) throw Error(MENSAGEM_SUBREGIOES_PENDENTE);
    const existentes = new Set(
      atuais.subregioes.filter((s) => s.uf === "SP").map((s) => s.nome.toLowerCase()),
    );
    let criadas = 0;
    for (const m of SUBREGIOES_SP) {
      if (existentes.has(m.nome.toLowerCase())) continue;
      await rpcSubregiao(context.supabase, "mimo_rep_subregiao_salvar", a.empresaId, {
        id: null,
        versao: null,
        uf: "SP",
        nome: m.nome,
        cidades: m.cidades,
        representante_id: null,
      });
      criadas++;
    }
    return { criadas };
  });

export const carregarRepresentantesComerciais = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const a = await exigirGestao(context);
    return carregarBase(context.supabase, a.empresaId);
  });

export const desempenhoRepresentantesComerciais = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => periodoRepresentantesSchema.parse(v))
  .handler(async ({ context, data }) => {
    const a = await exigirGestao(context);
    const base = await carregarBase(context.supabase, a.empresaId);
    const negociacoes = await paginar<{ unidade_id: string; lead_id: string }>(
      (de, ate) =>
        context.supabase
          .from("mimo_carteira_negociacoes")
          .select("unidade_id,lead_id")
          .eq("empresa_id", a.empresaId)
          .order("unidade_id")
          .order("lead_id")
          .range(de, ate),
      "Não foi possível carregar as negociações.",
    );
    const { tiraClient } = await import("./mimo-pedido-db");
    // Fonte canônica de pedidos (visão segura); período pela data de faturamento registrada.
    const brutos = await paginar(
      (de, ate) =>
        tiraClient(context.supabase)
          .from("mimo_tira_pedidos_seguros")
          .select(
            "id,lead_id,status,total,faturado_em:documento->pagamento->>faturadoEm,amostra:documento->>amostra",
          )
          .eq("empresa_id", a.empresaId)
          .in("status", [...STATUS_FATURADOS])
          .gte("documento->pagamento->>faturadoEm", data.de)
          .lte("documento->pagamento->>faturadoEm", data.ate)
          .order("id")
          .range(de, ate),
      "Não foi possível carregar os pedidos.",
    );
    // Pedido de amostra não é venda: fica fora do faturamento do representante.
    const pedidos: PedidoFaturadoRep[] = (brutos as unknown as Record<string, unknown>[])
      .filter((p) => contaNasVendas(p.amostra))
      .map((p) => {
        const total = Number(p.total);
        if (!Number.isSafeInteger(total) || total < 0) throw Error("Pedido com total inválido.");
        return {
          id: String(p.id),
          lead_id: String(p.lead_id),
          status: String(p.status),
          total,
          faturado_em: typeof p.faturado_em === "string" ? p.faturado_em : null,
        };
      });
    return { periodo: data, ...calcularDesempenho({ ...base, negociacoes, pedidos }) };
  });

/**
 * Faturamento por representante a partir das NF-e de saída do Omie (somente leitura).
 * Revalida empresa, vínculo ativo e papel administrador/gestor antes de qualquer chamada.
 */
export const faturamentoOmieRepresentantesComerciais = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => periodoRepresentantesSchema.parse(v))
  .handler(async ({ context, data }): Promise<RespostaFaturamentoOmie> => {
    const a = await exigirGestao(context);
    const { configOmie } = await import("./mimo-omie.server");
    const cfg = configOmie();
    if (!cfg || cfg.empresaId !== a.empresaId)
      return { disponivel: false, mensagem: MENSAGEM_OMIE_INDISPONIVEL_REPRESENTANTES };
    const base = await carregarBase(context.supabase, a.empresaId);
    // CNPJ/CPF somente das unidades com atribuição manual, para casar com o cliente do Omie.
    const ids = [
      ...new Set(base.clientes.filter((c) => c.representante_id).map((c) => c.unidade_id)),
    ];
    const unidadesManuais: UnidadeManualOmie[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const r = await context.supabase
        .from("mimo_carteira_unidades")
        .select("id,cnpj")
        .eq("empresa_id", a.empresaId)
        .in("id", ids.slice(i, i + 200));
      if (r.error || !r.data) erroRpc(r.error, "Não foi possível carregar a carteira.");
      for (const u of r.data) unidadesManuais.push({ unidade_id: u.id, cnpj: u.cnpj ?? "" });
    }
    const { consultarFaturamentoOmie } = await import("./mimo-representantes-omie.server");
    return {
      disponivel: true,
      resultado: await consultarFaturamentoOmie(cfg, data, { ...base, unidadesManuais }),
    };
  });

export const salvarRepresentanteComercial = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => representanteComercialSchema.parse(v))
  .handler(async ({ context, data }) => {
    const a = await exigirGestao(context);
    const r = await repDb(context.supabase).rpc("mimo_rep_comercial_salvar", {
      _empresa: a.empresaId,
      _dados: data as unknown as Json,
    });
    if (r.error) erroRpc(r.error, "Não foi possível salvar o representante.");
    return r.data as unknown as RepresentanteComercial;
  });

export const importarRepresentantesComerciais = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => importacaoRepresentantesSchema.parse(v))
  .handler(async ({ context, data }) => {
    const a = await exigirGestao(context);
    const { createHash } = await import("node:crypto");
    const hash = createHash("sha256").update(JSON.stringify(data)).digest("hex");
    const r = await repDb(context.supabase).rpc("mimo_rep_comerciais_importar", {
      _empresa: a.empresaId,
      _dados: { ...data, hash } as unknown as Json,
    });
    if (r.error) erroRpc(r.error, "Não foi possível importar a planilha.");
    return r.data as {
      criados: number;
      atualizados: number;
      inalterados: number;
      territorios: number;
    };
  });

export const atribuirClienteRepresentante = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => clienteRepresentanteSchema.parse(v))
  .handler(async ({ context, data }) => {
    const a = await exigirGestao(context);
    const r = await repDb(context.supabase).rpc("mimo_rep_comercial_cliente", {
      _empresa: a.empresaId,
      _dados: data as unknown as Json,
    });
    if (r.error) erroRpc(r.error, "Não foi possível alterar o representante do cliente.");
    return r.data as unknown as ClienteRepresentante;
  });

export const historicoRepresentantesComerciais = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) =>
    z
      .object({
        entidade: z.enum([
          "representante",
          "territorio",
          "cliente",
          "importacao",
          "vendedor_omie",
          "comissao_nf",
          "subregiao",
        ]),
        referencia: z.string().min(1).max(64),
      })
      .strict()
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    const a = await exigirGestao(context);
    const r = await repDb(context.supabase)
      .from("mimo_rep_comerciais_historico")
      .select("*")
      .eq("empresa_id", a.empresaId)
      .eq("entidade", data.entidade)
      .eq("referencia", data.referencia)
      .order("id", { ascending: false })
      .limit(100);
    if (r.error) erroRpc(r.error, "Não foi possível carregar o histórico.");
    return r.data ?? [];
  });

// ---------------------------------------------------------------- Clientes e comissões (por NF)

/** NF, pedidos, títulos e vendedores do Omie no período (somente leitura). */
export const comissoesNfOmieRepresentantes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => periodoRepresentantesSchema.parse(v))
  .handler(async ({ context, data }): Promise<RespostaOmieComissoes> => {
    const a = await exigirGestao(context);
    const { configOmie } = await import("./mimo-omie.server");
    const cfg = configOmie();
    if (!cfg || cfg.empresaId !== a.empresaId)
      return { disponivel: false, mensagem: MENSAGEM_OMIE_INDISPONIVEL_REPRESENTANTES };
    const { consultarComissoesNfOmie } = await import("./mimo-representantes-comissoes-nf.server");
    return { disponivel: true, dados: await consultarComissoesNfOmie(cfg, data) };
  });

/**
 * Vínculos vendedor do Omie → representante e lançamentos por NF.
 * `habilitado: false` enquanto a migração mimo-representantes-comissoes-nf.sql não for aplicada;
 * `parcelasHabilitadas: false` enquanto faltar a mimo-representantes-comissoes-parcelas.sql (os
 * lançamentos de recebimento e pagamento valem então para a NF inteira).
 */
export const lancamentosComissoesNf = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const a = await exigirGestao(context);
    const db = repDb(context.supabase);
    const vinculos = await db
      .from("mimo_rep_comerciais_vendedores_omie")
      .select("omie_vendedor,representante_id,nome_omie")
      .eq("empresa_id", a.empresaId)
      .limit(1000);
    if (vinculos.error) {
      if (semTabela(vinculos.error))
        return {
          habilitado: false as const,
          parcelasHabilitadas: false,
          vinculos: [],
          lancamentos: [],
        };
      erroRpc(vinculos.error, "Não foi possível carregar os vendedores do Omie.");
    }
    const colunas =
      "omie_nf,numero_nf,data_carregamento,data_entrega,devolucao_centavos,recebimento_confirmado,comissao_paga_em,observacao,versao,updated_at";
    const sonda = await db.from("mimo_rep_comissoes_nf").select("parcelas").limit(1);
    if (sonda.error && !["42703", "PGRST204"].includes(sonda.error.code))
      erroRpc(sonda.error, "Não foi possível carregar os lançamentos das notas.");
    const parcelasHabilitadas = !sonda.error;
    const lancamentos = await paginar<LancamentoComissaoNf>(
      (de, ate) =>
        db
          .from("mimo_rep_comissoes_nf")
          .select<string, LancamentoComissaoNf>(
            parcelasHabilitadas ? `${colunas},parcelas` : colunas,
          )
          .eq("empresa_id", a.empresaId)
          .order("omie_nf")
          .range(de, ate),
      "Não foi possível carregar os lançamentos das notas.",
    );
    return {
      habilitado: true as const,
      parcelasHabilitadas,
      vinculos: (vinculos.data ?? []).map((v) => ({
        ...v,
        omie_vendedor: Number(v.omie_vendedor),
      })),
      lancamentos: lancamentos.map((l) => ({
        ...l,
        omie_nf: Number(l.omie_nf),
        devolucao_centavos: l.devolucao_centavos === null ? null : Number(l.devolucao_centavos),
      })),
    };
  });

export const salvarLancamentoComissaoNf = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => lancamentoComissaoNfSchema.parse(v))
  .handler(async ({ context, data }) => {
    const a = await exigirGestao(context);
    const r = await repDb(context.supabase).rpc("mimo_rep_comissao_nf_salvar", {
      _empresa: a.empresaId,
      _dados: data as unknown as Json,
    });
    if (r.error) erroRpc(r.error, "Não foi possível salvar o lançamento da nota.");
    return r.data as unknown as LancamentoComissaoNf;
  });

export const vincularVendedorOmie = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => vinculoVendedorSchema.parse(v))
  .handler(async ({ context, data }) => {
    const a = await exigirGestao(context);
    const r = await repDb(context.supabase).rpc("mimo_rep_vendedor_omie", {
      _empresa: a.empresaId,
      _dados: data as unknown as Json,
    });
    if (r.error) erroRpc(r.error, "Não foi possível vincular o vendedor do Omie.");
    return r.data as unknown as VinculoVendedorOmie | null;
  });
