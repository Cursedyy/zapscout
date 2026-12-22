import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { podeAbrirPagina } from "./mimo-acesso";
import {
  DIAS_AUDITORIA_AGENTE,
  LOTE_MAXIMO_IA_AUDITORIA,
  LOTE_SEM_IA_AUDITORIA_AGENTE,
  PROVEDORES_IA_AUDITORIA,
  RITMOS_IA_AUDITORIA,
  TETO_AUDITORIA_AGENTE,
} from "./mimo-agente-auditoria";

/** Same rule as the agent: only active administrador/gestor, rechecked on every call. */
async function exigirGestaoAgente(supabase: unknown, userId: string) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const a = await exigirMimo(supabase as Parameters<typeof exigirMimo>[0], userId);
  if (!podeAbrirPagina(a.papel, "/mimo/agente") || !["administrador", "gestor"].includes(a.papel))
    throw Error("Somente gestão pode auditar as conversas do agente.");
  return a;
}

const reavaliacaoSchema = z
  .object({
    conversas: z.array(z.string().uuid()).min(1).max(TETO_AUDITORIA_AGENTE),
    inicio: z.string().datetime({ offset: true }),
    fim: z.string().datetime({ offset: true }),
  })
  .refine((r) => {
    const inicio = Date.parse(r.inicio),
      fim = Date.parse(r.fim);
    return (
      fim > inicio &&
      fim <= Date.now() + 60_000 &&
      fim - inicio <= (DIAS_AUDITORIA_AGENTE + 1) * 86_400_000
    );
  }, "Período inválido.");

/**
 * Lists the conversations of the last 7 days and opens the run record (when 0079 exists).
 * With `reavaliar`, opens a NEW run (the record is append-only) for the given conversations of a
 * previous run's period, so the model can evaluate the ones it did not reach.
 */
export const iniciarAuditoriaAgenteMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => z.object({ reavaliar: reavaliacaoSchema.optional() }).parse(v ?? {}))
  .handler(async ({ context, data }) => {
    const a = await exigirGestaoAgente(context.supabase, context.userId);
    const {
      candidatasAuditoriaAgente,
      conversasDaEmpresaAuditoria,
      iniciarRegistroAuditoria,
      provedorIaAuditoria,
    } = await import("./mimo-agente-auditoria.server");
    const leitor = context.supabase as unknown as SupabaseClient;
    const janela = data.reavaliar
      ? await (async () => {
          const conversas = await conversasDaEmpresaAuditoria(
            leitor,
            a.empresaId,
            data.reavaliar!.conversas,
          );
          return {
            inicio: new Date(data.reavaliar!.inicio).toISOString(),
            fim: new Date(data.reavaliar!.fim).toISOString(),
            total: conversas.length,
            conversas,
            leituraCompleta: true,
          };
        })()
      : await candidatasAuditoriaAgente(leitor, a.empresaId);
    const auditoria = await iniciarRegistroAuditoria(a.empresaId, context.userId, {
      inicio: janela.inicio,
      fim: janela.fim,
      total: janela.total,
      auditadas: janela.conversas.length,
    });
    // Which model will evaluate (the client drives that provider's pace); never the key itself.
    return { ...janela, auditoria, historico: auditoria !== null, provedorIa: provedorIaAuditoria() };
  });

/**
 * Audits one batch, appends the final items to the caller's own run and hands the undecided leads
 * back to the agent.
 * `iaMaximo` caps the model calls of this request (0: none, pending ones recorded as `semIaPor`).
 */
export const auditarLoteAgenteMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) =>
    z
      .object({
        conversas: z.array(z.string().uuid()).min(1).max(LOTE_SEM_IA_AUDITORIA_AGENTE),
        auditoria: z.string().uuid().nullable(),
        iaMaximo: z.number().int().min(0).max(LOTE_MAXIMO_IA_AUDITORIA),
        semIaPor: z.enum(["pendente_ia", "limite_uso"]).default("pendente_ia"),
        // Older clients do not send it: Gemini's pace, the safe one.
        provedor: z.enum(PROVEDORES_IA_AUDITORIA).default("gemini"),
      })
      .refine(
        (d) =>
          d.iaMaximo <= RITMOS_IA_AUDITORIA[d.provedor].lote &&
          (d.iaMaximo === 0 || d.conversas.length <= RITMOS_IA_AUDITORIA[d.provedor].lote),
        "Lote grande demais para avaliar com IA.",
      )
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    const a = await exigirGestaoAgente(context.supabase, context.userId);
    const { auditarLoteAgente, registrarItensAuditoria, retomarItensAuditoria } =
      await import("./mimo-agente-auditoria.server");
    const r = await auditarLoteAgente(
      context.supabase as unknown as SupabaseClient,
      a.empresaId,
      [...new Set(data.conversas)],
      { iaMaximo: data.iaMaximo, semIaPor: data.semIaPor, provedor: data.provedor },
    );
    // Postponed conversations are not recorded now: the same run retries them.
    const salvo = data.auditoria
      ? await registrarItensAuditoria(a.empresaId, context.userId, data.auditoria, r.itens)
      : false;
    return { ...r, ...(await retomarItensAuditoria(a.empresaId, context.userId, r.itens)), salvo };
  });

export const historicoAuditoriaAgenteMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const a = await exigirGestaoAgente(context.supabase, context.userId);
    const { historicoAuditoriasAgente, provedorIaAuditoria } =
      await import("./mimo-agente-auditoria.server");
    const historico = await historicoAuditoriasAgente(
      context.supabase as unknown as SupabaseClient,
      a.empresaId,
    );
    return { ...historico, provedorIa: provedorIaAuditoria() };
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
