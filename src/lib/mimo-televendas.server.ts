import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { exigirMimo } from "./mimo-leads.server";
import { competenciaDreSchema, documentoDreSchema, type DocumentoDre } from "./mimo-televendas-dre";
import {
  montarOperacionalTelevendas,
  pendenciasValidacaoTelevendas,
  podeGerirTelevendas,
  salvarTelevendasSchema,
  validarTelevendasSchema,
  type MetasTelevendas,
  type OperacionalTelevendas,
} from "./mimo-televendas";
import { limitesMes, hojeMimo } from "./mimo-periodo";
import { lerPaginasComerciais } from "./mimo-comercial-paginacao";
import { tiraClient } from "./mimo-pedido-db";
import { comercialV2 } from "./mimo-comercial-v2-db";
import { contaNasVendas } from "./mimo-pedido";

export type RegistroTele = {
  empresa_id: string;
  competencia: string;
  versao: number;
  estado: "rascunho" | "validado";
  documento: DocumentoDre;
  metas: MetasTelevendas;
  fonte: string;
  motivo: string;
  responsavel_financeiro: string | null;
  comprovacao: string | null;
  validado_por: string | null;
  validado_em: string | null;
  operacional: OperacionalTelevendas | null;
  autor_id: string;
  atualizado_em: string;
};
type Table<R> = { Row: R; Insert: never; Update: never; Relationships: [] };
type BancoTele = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      mimo_televendas_meses: Table<RegistroTele>;
      mimo_televendas_historico: Table<{
        empresa_id: string;
        competencia: string;
        versao: number;
        registro: RegistroTele;
        autor_id: string;
        criado_em: string;
      }>;
    };
    Functions: Database["public"]["Functions"] & {
      mimo_televendas_gravar: {
        Args: {
          _empresa: string;
          _ator: string;
          _competencia: string;
          _versao: number;
          _acao: string;
          _dados: Json;
        };
        Returns: RegistroTele;
      };
    };
  };
};
const banco = (db: SupabaseClient<Database>) => db as unknown as SupabaseClient<BancoTele>;
type Contexto = { supabase: SupabaseClient<Database>; userId: string };
export const TELE_PENDENTE =
  "Tele Vendas aguarda a ativação da estrutura no banco. Nenhum valor foi salvo.";
export const faltaEstruturaTele = (e: { code?: string } | null) =>
  !!e && ["42P01", "PGRST205", "PGRST202"].includes(e.code ?? "");
async function gestao(c: Contexto) {
  const a = await exigirMimo(c.supabase, c.userId);
  if (!podeGerirTelevendas(a.papel)) throw Error("Acesso negado.");
  return a;
}
function erro(e: { code?: string } | null) {
  if (faltaEstruturaTele(e)) return Error(TELE_PENDENTE);
  if (e?.code === "40001")
    return Error("O mês mudou durante a edição. Recarregue antes de salvar.");
  return Error("Não foi possível gravar Tele Vendas. Confira os campos e tente novamente.");
}

export async function operacionalTele(
  db: SupabaseClient<Database>,
  empresa: string,
  competencia: string,
) {
  const { inicio, fim } = limitesMes(competencia),
    de = `${inicio}T00:00:00-03:00`,
    ate = `${fim}T23:59:59.999-03:00`;
  const [pedidos, leads, conversoes] = await Promise.all([
    lerPaginasComerciais((a, b) =>
      tiraClient(db)
        .from("mimo_tira_pedidos_seguros")
        .select("id,lead_id,total,status,created_at,amostra:documento->>amostra", {
          count: "exact",
        })
        .eq("empresa_id", empresa)
        .gte("created_at", de)
        .lte("created_at", ate)
        .order("id")
        .range(a, b),
    ),
    lerPaginasComerciais((a, b) =>
      db
        .from("mimo_leads")
        .select("id,entrada_em,qualificacao", { count: "exact" })
        .eq("empresa_id", empresa)
        .gte("entrada_em", de)
        .lte("entrada_em", ate)
        .order("id")
        .range(a, b),
    ),
    lerPaginasComerciais((a, b) =>
      comercialV2(db)
        .from("mimo_pedidos_conversao")
        .select("id,lead_id,total,status,primeira_confirmacao", { count: "exact" })
        .eq("empresa_id", empresa)
        .gte("primeira_confirmacao", de)
        .lte("primeira_confirmacao", ate)
        .order("id")
        .range(a, b),
    ),
  ]);
  const permitidos = new Set<string>();
  for (let i = 0; i < conversoes.length; i += 200) {
    const ids = conversoes.slice(i, i + 200).map((p) => p.id);
    const flags = await lerPaginasComerciais((a, b) =>
      tiraClient(db)
        .from("mimo_tira_pedidos_seguros")
        .select("id,amostra:documento->>amostra", { count: "exact" })
        .eq("empresa_id", empresa)
        .in("id", ids)
        .order("id")
        .range(a, b),
    );
    if (flags.length !== ids.length) throw Error("Conversão indisponível: pedidos incompletos.");
    for (const p of flags) if (contaNasVendas(p.amostra)) permitidos.add(p.id);
  }
  return montarOperacionalTelevendas(
    competencia,
    pedidos,
    leads,
    conversoes.filter((p) => permitidos.has(p.id)),
  );
}

export async function consultarTele(c: Contexto, entrada: string) {
  const competencia = competenciaDreSchema.parse(entrada),
    a = await gestao(c),
    db = banco(c.supabase);
  const r = await db
    .from("mimo_televendas_meses")
    .select("*")
    .eq("empresa_id", a.empresaId)
    .eq("competencia", competencia)
    .maybeSingle();
  if (faltaEstruturaTele(r.error)) return { disponivel: false as const, motivo: TELE_PENDENTE };
  if (r.error) throw Error("Não foi possível consultar a DRE.");
  const [historico, ano] = await Promise.all([
    lerPaginasComerciais((de, ate) =>
      db
        .from("mimo_televendas_historico")
        .select("registro", { count: "exact" })
        .eq("empresa_id", a.empresaId)
        .eq("competencia", competencia)
        .order("versao", { ascending: false })
        .range(de, ate),
    ),
    lerPaginasComerciais((de, ate) =>
      db
        .from("mimo_televendas_meses")
        .select("*", { count: "exact" })
        .eq("empresa_id", a.empresaId)
        .gte("competencia", `${competencia.slice(0, 4)}-01-01`)
        .lte("competencia", `${competencia.slice(0, 4)}-12-01`)
        .order("competencia")
        .range(de, ate),
    ),
  ]);
  let operacional: OperacionalTelevendas | null = null,
    erroOperacional: string | null = null;
  try {
    operacional = await operacionalTele(c.supabase, a.empresaId, competencia);
  } catch {
    erroOperacional =
      "Indicadores operacionais indisponíveis ou incompletos. Atualize antes de validar o mês.";
  }
  return {
    disponivel: true as const,
    registro: r.data,
    historico: historico.map((h) => h.registro),
    ano,
    operacional,
    erroOperacional,
  };
}

export async function salvarTele(c: Contexto, entrada: unknown) {
  const d = salvarTelevendasSchema.parse(entrada),
    a = await gestao(c);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = await banco(supabaseAdmin).rpc("mimo_televendas_gravar", {
    _empresa: a.empresaId,
    _ator: c.userId,
    _competencia: d.competencia,
    _versao: d.versao,
    _acao: "salvar",
    _dados: { documento: d.documento, metas: d.metas, fonte: d.fonte, motivo: d.motivo } as Json,
  });
  if (r.error || !r.data) throw erro(r.error);
  return r.data;
}
export async function validarTele(c: Contexto, entrada: unknown) {
  const d = validarTelevendasSchema.parse(entrada),
    a = await gestao(c);
  if (d.competencia > `${hojeMimo().slice(0, 7)}-01`)
    throw Error("Não é possível validar uma competência futura.");
  const r = await banco(c.supabase)
    .from("mimo_televendas_meses")
    .select("*")
    .eq("empresa_id", a.empresaId)
    .eq("competencia", d.competencia)
    .maybeSingle();
  if (r.error) throw erro(r.error);
  if (!r.data || r.data.versao !== d.versao || r.data.estado !== "rascunho")
    throw Error("Recarregue e salve o rascunho antes de validar.");
  if (pendenciasValidacaoTelevendas(documentoDreSchema.parse(r.data.documento)).length)
    throw Error(
      "Preencha todos os valores, metas e tributos da DRE. Zero deve ser informado explicitamente.",
    );
  const operacional = await operacionalTele(c.supabase, a.empresaId, d.competencia);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const gravado = await banco(supabaseAdmin).rpc("mimo_televendas_gravar", {
    _empresa: a.empresaId,
    _ator: c.userId,
    _competencia: d.competencia,
    _versao: d.versao,
    _acao: "validar",
    _dados: {
      responsavelFinanceiro: d.responsavelFinanceiro,
      comprovacao: d.comprovacao,
      operacional,
    } as Json,
  });
  if (gravado.error || !gravado.data) throw erro(gravado.error);
  return gravado.data;
}
