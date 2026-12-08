import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  comMetasHerdadas,
  competenciaMetaSchema,
  resolverMetasDoMes,
  salvarMetasIndicadoresSchema,
} from "./mimo-metas-indicadores";

const LEEM = ["administrador", "gestor", "marketing", "lider_marketing"];
const EDITAM = ["administrador", "gestor", "lider_marketing"];
const FALTA_MIGRACAO = ["42P01", "PGRST205", "PGRST202", "42883"];

type Contexto = { supabase: SupabaseClient<Database>; userId: string };

/**
 * Metas do mês com a RLS de quem consulta. Sem a tabela (migração preparada ainda não aplicada) devolve
 * `migracaoPendente` e nenhuma meta: os painéis seguem mostrando o realizado.
 */
export async function lerMetasIndicadores(context: Contexto, competencia: string) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const { empresaId, papel } = await exigirMimo(context.supabase, context.userId);
  const vazio = { competencia, metas: {}, versao: 0, herdadaDe: null as string | null };
  if (!LEEM.includes(papel)) return { ...vazio, migracaoPendente: false, podeEditar: false };
  // Tabela e RPC ainda não estão nos tipos gerados.
  const db = context.supabase as unknown as SupabaseClient;
  const r = await db
    .from("mimo_metas_indicadores")
    .select("competencia,versao,metas")
    .eq("empresa_id", empresaId)
    .lte("competencia", competencia)
    .order("competencia", { ascending: false })
    .limit(1);
  if (r.error) {
    if (FALTA_MIGRACAO.includes(r.error.code)) return { ...vazio, migracaoPendente: true, podeEditar: false };
    throw Error("Não foi possível carregar as metas.");
  }
  const linha = (r.data?.[0] ?? null) as { competencia: string; versao: number; metas: unknown } | null;
  return {
    competencia,
    ...resolverMetasDoMes(competencia, linha),
    migracaoPendente: false,
    podeEditar: EDITAM.includes(papel),
  };
}

export const consultarMetasIndicadores = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ competencia: competenciaMetaSchema }).strict())
  .handler(({ context, data }) => lerMetasIndicadores(context, data.competencia));

export const salvarMetasIndicadores = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(salvarMetasIndicadoresSchema)
  .handler(async ({ context, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const { empresaId, papel } = await exigirMimo(context.supabase, context.userId);
    if (!EDITAM.includes(papel)) throw Error("Somente a gestão pode alterar as metas.");
    const db = context.supabase as unknown as SupabaseClient;
    const metas =
      data.versao === 0
        ? comMetasHerdadas(data.metas, await lerMetasIndicadores(context, data.competencia))
        : data.metas;
    const { error } = await db.rpc("mimo_metas_indicadores_salvar", {
      _empresa: empresaId,
      _competencia: data.competencia,
      _versao: data.versao,
      _metas: metas,
    });
    if (error?.code === "40001")
      throw Error("Outra pessoa alterou as metas deste mês. Feche, confira os valores e tente de novo.");
    if (error)
      throw Error(
        FALTA_MIGRACAO.includes(error.code)
          ? "As metas ainda não podem ser gravadas: falta aplicar a migração de metas dos indicadores."
          : "Não foi possível salvar as metas. Tente novamente.",
      );
    return lerMetasIndicadores(context, data.competencia);
  });
