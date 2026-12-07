import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { exigirMimo } from "./mimo-leads.server";
import { podeAbrirPagina, type PapelMimo } from "./mimo-acesso";
import { dreSchema, type Dre } from "./mimo-dre";

async function gestao(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { empresaId, papel } = await exigirMimo(context.supabase, context.userId);
  if (!podeAbrirPagina(papel as PapelMimo, "/mimo/dre")) throw Error("Acesso negado.");
  // Tabela e RPC da 0084 ainda não estão nos tipos gerados.
  return { empresaId, db: context.supabase as unknown as SupabaseClient };
}
const FALTA_MIGRACAO = ["42P01", "PGRST205", "PGRST202", "42883"];

export const consultarDreMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { empresaId, db } = await gestao(context);
    const anos: (Dre & { atualizadoEm: string })[] = [];
    const r = await db
      .from("mimo_dre_planilha")
      .select("ano,dados,atualizado_em")
      .eq("empresa_id", empresaId)
      .order("ano", { ascending: false });
    if (r.error) {
      if (FALTA_MIGRACAO.includes(r.error.code)) return { migracaoPendente: true, anos };
      throw Error("Não foi possível carregar a DRE.");
    }
    for (const l of r.data ?? [])
      anos.push({
        ...dreSchema.parse({ ...l.dados, ano: l.ano }),
        atualizadoEm: String(l.atualizado_em),
      });
    return { migracaoPendente: false, anos };
  });

export const salvarDreMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => dreSchema.parse(v))
  .handler(async ({ data, context }) => {
    const { empresaId, db } = await gestao(context);
    const { error } = await db.rpc("mimo_dre_planilha_salvar", {
      _empresa: empresaId,
      _ano: data.ano,
      _dados: { meses: data.meses },
    });
    if (error)
      throw Error(
        FALTA_MIGRACAO.includes(error.code)
          ? "Falta aplicar a migração 0084."
          : "Não foi possível salvar a DRE.",
      );
    return { ok: true };
  });
