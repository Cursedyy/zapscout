import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { lerPaginasComerciais } from "./mimo-comercial-paginacao";

type Linha = { chave: string; data_inicio: string; data_fim: string };

/** Diária e com os três IDs: mesma chave na planilha e na conexão, então atualiza em vez de somar. */
const porCodigo = (l: Linha) =>
  l.data_inicio === l.data_fim && /^[^|]+\|[^|]+\|\d+\|\d+\|\d+$/.test(l.chave);

/** Linhas novas que somariam em dobro com linhas já gravadas em outro formato. */
export function separarSobrepostas<T extends Linha>(novas: T[], existentes: Linha[]) {
  const sobrepostas = new Set(
    novas.filter((n) =>
      existentes.some(
        (e) => porCodigo(e) !== porCodigo(n) && e.data_inicio <= n.data_fim && e.data_fim >= n.data_inicio,
      ),
    ),
  );
  return { livres: novas.filter((n) => !sobrepostas.has(n)), sobrepostas: sobrepostas.size };
}

export async function separarDoBanco<T extends Linha>(db: SupabaseClient<Database>, empresaId: string, novas: T[]) {
  if (!novas.length) return { livres: novas, sobrepostas: 0 };
  const inicio = novas.reduce((m, l) => (l.data_inicio < m ? l.data_inicio : m), novas[0].data_inicio);
  const fim = novas.reduce((m, l) => (l.data_fim > m ? l.data_fim : m), novas[0].data_fim);
  const existentes = await lerPaginasComerciais<Linha>((de, ate) =>
    db.from("mimo_meta_ads_metricas").select("id,chave,data_inicio,data_fim", { count: "exact" })
      .eq("empresa_id", empresaId).lte("data_inicio", fim).gte("data_fim", inicio).order("id").range(de, ate),
  );
  return separarSobrepostas(novas, existentes);
}
