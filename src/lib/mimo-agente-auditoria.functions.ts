import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { podeAbrirPagina } from "./mimo-acesso";
import { LOTE_AUDITORIA_AGENTE } from "./mimo-agente-auditoria";

/** Same rule as the agent: only active administrador/gestor, rechecked on every call. */
async function exigirGestaoAgente(supabase: unknown, userId: string) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const a = await exigirMimo(supabase as Parameters<typeof exigirMimo>[0], userId);
  if (!podeAbrirPagina(a.papel, "/mimo/agente") || !["administrador", "gestor"].includes(a.papel))
    throw Error("Somente gestão pode auditar as conversas do agente.");
  return a;
}

/** Lists the conversations of the last 7 days and opens the run record (when 0079 exists). */
export const iniciarAuditoriaAgenteMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const a = await exigirGestaoAgente(context.supabase, context.userId);
    const { candidatasAuditoriaAgente, iniciarRegistroAuditoria } =
      await import("./mimo-agente-auditoria.server");
    const janela = await candidatasAuditoriaAgente(context.supabase as unknown as SupabaseClient, a.empresaId);
    const auditoria = await iniciarRegistroAuditoria(a.empresaId, context.userId, {
      inicio: janela.inicio,
      fim: janela.fim,
      total: janela.total,
      auditadas: janela.conversas.length,
    });
    return { ...janela, auditoria, historico: auditoria !== null };
  });

/** Audits one batch; read-only except for appending the items to the caller's own run. */
export const auditarLoteAgenteMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) =>
    z
      .object({
        conversas: z.array(z.string().uuid()).min(1).max(LOTE_AUDITORIA_AGENTE),
        auditoria: z.string().uuid().nullable(),
      })
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    const a = await exigirGestaoAgente(context.supabase, context.userId);
    const { auditarLoteAgente, registrarItensAuditoria } =
      await import("./mimo-agente-auditoria.server");
    const itens = await auditarLoteAgente(
      context.supabase as unknown as SupabaseClient,
      a.empresaId,
      [...new Set(data.conversas)],
    );
    const salvo = data.auditoria
      ? await registrarItensAuditoria(a.empresaId, context.userId, data.auditoria, itens)
      : false;
    return { itens, salvo };
  });

export const historicoAuditoriaAgenteMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const a = await exigirGestaoAgente(context.supabase, context.userId);
    const { historicoAuditoriasAgente } = await import("./mimo-agente-auditoria.server");
    return historicoAuditoriasAgente(context.supabase as unknown as SupabaseClient, a.empresaId);
  });

export const itensAuditoriaAgenteMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => z.object({ auditoria: z.string().uuid() }).parse(v))
  .handler(async ({ context, data }) => {
    const a = await exigirGestaoAgente(context.supabase, context.userId);
    const { itensAuditoriaAgente } = await import("./mimo-agente-auditoria.server");
    return itensAuditoriaAgente(
      context.supabase as unknown as SupabaseClient,
      a.empresaId,
      data.auditoria,
    );
  });
