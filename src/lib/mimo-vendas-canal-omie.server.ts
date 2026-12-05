import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { ehCanalVendedorOmie, type CanalVendedorOmie } from "./mimo-vendas-canal";

type Linha = { empresa_id: string; vendedor_codigo: number; vendedor_nome: string; canal: string };
export type BancoVendedorCanal = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      mimo_omie_vendedor_canal: { Row: Linha; Insert: Partial<Linha>; Update: never; Relationships: [] };
    };
    Functions: Omit<Database["public"]["Functions"], "mimo_omie_vendedor_canal_definir"> & {
      mimo_omie_vendedor_canal_definir: {
        Args: { _empresa: string; _vendedor: number; _nome: string; _canal: string | null };
        Returns: undefined;
      };
    };
  };
};
export const vendedorCanalDb = (c: SupabaseClient<Database>) => c as unknown as SupabaseClient<BancoVendedorCanal>;

/** Tabela/função ainda não existe: a migração 0082 não foi aplicada. */
export const migracaoCanalAusente = (e: { code?: string } | null) =>
  !!e && ["42P01", "42883", "PGRST202", "PGRST205"].includes(e.code ?? "");

/** Canal de cada vendedor do Omie (RLS: administrador/gestor). Sem a 0082 devolve `pendente: true`. */
export async function lerCanaisVendedoresOmie(supabase: SupabaseClient<Database>, empresaId: string) {
  const r = await vendedorCanalDb(supabase).from("mimo_omie_vendedor_canal")
    .select("vendedor_codigo,canal").eq("empresa_id", empresaId).limit(1000);
  if (migracaoCanalAusente(r.error)) return { pendente: true, mapa: new Map<number, CanalVendedorOmie>() };
  if (r.error) throw Error("Não foi possível carregar o canal dos vendedores do Omie.");
  const mapa = new Map<number, CanalVendedorOmie>();
  for (const l of r.data ?? []) if (ehCanalVendedorOmie(l.canal)) mapa.set(Number(l.vendedor_codigo), l.canal);
  return { pendente: false, mapa };
}
