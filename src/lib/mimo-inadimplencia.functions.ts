import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import {
  MAX_NOMES_CLIENTES,
  periodoInadimplenciaSchema,
  type BaseInadimplencia,
  type ResultadoInadimplencia,
} from "./mimo-inadimplencia";

export const MENSAGEM_OMIE_INDISPONIVEL =
  "Integração Omie indisponível: as credenciais do Omie da MiMo não estão configuradas no servidor. Solicite a configuração à administração.";

export type RespostaInadimplencia =
  { disponivel: false; mensagem: string } | { disponivel: true; resultado: ResultadoInadimplencia; base?: BaseInadimplencia };

/**
 * Consulta somente leitura de "Contas a Receber" no Omie. Revalida empresa fixa,
 * vínculo ativo e papel administrador/gestor/administrativo a cada chamada (dados financeiros).
 */
export const consultarInadimplenciaMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(periodoInadimplenciaSchema)
  .handler(async ({ context, data }): Promise<RespostaInadimplencia> => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(context.supabase, context.userId);
    const { veFinanceiroOmie } = await import("./mimo-acesso");
    if (!veFinanceiroOmie(acesso.papel))
      throw Error("Acesso exclusivo à administração, gestão e administrativo.");
    const { configOmie } = await import("./mimo-omie.server");
    const cfg = configOmie();
    if (!cfg || cfg.empresaId !== acesso.empresaId)
      return { disponivel: false, mensagem: MENSAGEM_OMIE_INDISPONIVEL };
    const { consultarBaseInadimplenciaOmie } = await import("./mimo-inadimplencia.server");
    return { disponivel: true, ...(await consultarBaseInadimplenciaOmie(cfg, data)) };
  });

/**
 * Nomes dos clientes do ranking quando o período é trocado no painel (o recálculo é feito no
 * navegador, sem reler os títulos). Mesma autorização da consulta principal.
 */
export const nomesClientesInadimplenciaMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z
      .object({ codigos: z.array(z.number().int().positive().safe()).min(1).max(MAX_NOMES_CLIENTES) })
      .strict(),
  )
  .handler(async ({ context, data }): Promise<Record<string, string>> => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(context.supabase, context.userId);
    const { veFinanceiroOmie } = await import("./mimo-acesso");
    if (!veFinanceiroOmie(acesso.papel))
      throw Error("Acesso exclusivo à administração, gestão e administrativo.");
    const { configOmie } = await import("./mimo-omie.server");
    const cfg = configOmie();
    if (!cfg || cfg.empresaId !== acesso.empresaId) return {};
    const { consultarNomesClientesOmie } = await import("./mimo-inadimplencia.server");
    return consultarNomesClientesOmie(cfg, data.codigos);
  });
