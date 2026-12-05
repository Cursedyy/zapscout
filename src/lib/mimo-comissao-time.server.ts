import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { MetaComissao, TaxasComissao } from "./mimo-comissao-time";

type Tabela<R> = { Row: R; Insert: Partial<R>; Update: never; Relationships: [] };
type LinhaTaxas = {
  empresa_id: string;
  vigente_desde: string;
  pix_bps: number;
  cartao_bps: number;
  boleto_bps: number;
  pix_meta_bps: number;
  cartao_meta_bps: number;
  boleto_meta_bps: number;
  versao: number;
};
type LinhaMeta = {
  empresa_id: string;
  vendedor_id: string;
  vigente_desde: string;
  meta_centavos: number | null;
  versao: number;
};
export type BancoComissaoTime = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      mimo_comissao_time_taxas: Tabela<LinhaTaxas>;
      mimo_comissao_time_metas: Tabela<LinhaMeta>;
    };
    Functions: Omit<Database["public"]["Functions"], "mimo_comissao_time_definir_taxas" | "mimo_comissao_time_definir_meta"> & {
      mimo_comissao_time_definir_taxas: {
        Args: {
          _empresa: string;
          _vigente_desde: string;
          _versao: number;
          _pix_bps: number;
          _cartao_bps: number;
          _boleto_bps: number;
          _pix_meta_bps: number;
          _cartao_meta_bps: number;
          _boleto_meta_bps: number;
        };
        Returns: number;
      };
      mimo_comissao_time_definir_meta: {
        Args: {
          _empresa: string;
          _vendedor: string;
          _vigente_desde: string;
          _versao: number;
          _meta_centavos: number | null;
        };
        Returns: number;
      };
    };
  };
};

export const comissaoDb = (c: SupabaseClient<Database>) =>
  c as unknown as SupabaseClient<BancoComissaoTime>;

/** Tabela/função ainda não existe: a migração 0078 não foi aplicada. */
export const migracaoAusente = (e: { code?: string } | null) =>
  !!e && ["42P01", "42883", "PGRST202", "PGRST205"].includes(e.code ?? "");

/** Lê taxas e metas com o cliente de quem consulta (RLS: administrador/gestor/administrativo).
 * Sem a migração 0078 devolve `pendente: true` e listas vazias (o cálculo usa TAXAS_PADRAO). */
export async function lerConfigComissaoTime(
  supabase: SupabaseClient<Database>,
  empresaId: string,
): Promise<{ pendente: boolean; taxas: TaxasComissao[]; metas: MetaComissao[] }> {
  const db = comissaoDb(supabase);
  const [t, m] = await Promise.all([
    db
      .from("mimo_comissao_time_taxas")
      .select(
        "vigente_desde,pix_bps,cartao_bps,boleto_bps,pix_meta_bps,cartao_meta_bps,boleto_meta_bps,versao",
      )
      .eq("empresa_id", empresaId)
      .order("vigente_desde", { ascending: true })
      .limit(1000),
    db
      .from("mimo_comissao_time_metas")
      .select("vendedor_id,vigente_desde,meta_centavos,versao")
      .eq("empresa_id", empresaId)
      .order("vigente_desde", { ascending: true })
      .limit(10000),
  ]);
  if (migracaoAusente(t.error) || migracaoAusente(m.error))
    return { pendente: true, taxas: [], metas: [] };
  if (t.error || m.error) throw Error("Não foi possível carregar a configuração de comissão.");
  return {
    pendente: false,
    taxas: (t.data ?? []).map((r) => ({
      vigenteDesde: r.vigente_desde,
      pixBps: r.pix_bps,
      cartaoBps: r.cartao_bps,
      boletoBps: r.boleto_bps,
      pixMetaBps: r.pix_meta_bps,
      cartaoMetaBps: r.cartao_meta_bps,
      boletoMetaBps: r.boleto_meta_bps,
      versao: r.versao,
    })),
    metas: (m.data ?? []).map((r) => ({
      vendedorId: r.vendedor_id,
      vigenteDesde: r.vigente_desde,
      metaCentavos: r.meta_centavos === null ? null : Number(r.meta_centavos),
      versao: r.versao,
    })),
  };
}
