import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { podeGerenciarCampanhas } from "./mimo-campanhas";
import { cenarioCriativoSchema, pedidoCriativoSchema, usarCriativoSchema } from "./mimo-criativos";

export const LIMITE_CRIATIVOS_HORA = 30;
/** Cada cenário é uma imagem paga (centavos de dólar). */
export const LIMITE_CENARIOS_HORA = 40;

type Contexto = { supabase: SupabaseClient<Database>; userId: string };
async function acessoCriativos(context: Contexto) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const acesso = await exigirMimo(context.supabase, context.userId);
  if (!podeGerenciarCampanhas(acesso.papel))
    throw new Error("Somente administração, gestão e marketing podem gerar criativos.");
  return acesso;
}

async function exigirCriativos(context: Contexto, tipo: "criativo" | "cenario", limite: number) {
  const acesso = await acessoCriativos(context);
  const { checkRateLimit } = await import("./rate-limit.server");
  const chave = `mimo-${tipo}:${context.userId}`;
  if (!(await checkRateLimit(chave, limite, 60 * 60, { identifier: chave })))
    throw new Error("Você chegou ao limite desta hora. Tente de novo mais tarde.");
  return acesso;
}

export const gerarCriativosMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => pedidoCriativoSchema.parse(v))
  .handler(async ({ data, context }) => {
    const { empresaId } = await exigirCriativos(context, "criativo", LIMITE_CRIATIVOS_HORA);
    const { ErroClaude } = await import("./claude.server");
    const { gerarCriativos, guardarCriativos, lerAprendizado } =
      await import("./mimo-criativos.server");
    try {
      const criativos = await gerarCriativos(
        data,
        await lerAprendizado(context.supabase, empresaId),
      );
      return await guardarCriativos(context.supabase, empresaId, {
        pedido: data.pedido,
        ajuste: Boolean(data.base),
        criativos,
      });
    } catch (erro) {
      if (erro instanceof Error && erro.message.startsWith("A IA não conseguiu")) throw erro;
      console.error("[Criativos] geracao_falhou", {
        categoria: erro instanceof ErroClaude ? erro.categoria : "outra",
      });
      throw new Error("A IA não respondeu agora. Tente de novo em instantes.");
    }
  });

/** Baixar é o sinal de que a arte serviu: as próximas seguem essa direção. */
export const usarCriativoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => usarCriativoSchema.parse(v))
  .handler(async ({ data, context }) => {
    const { empresaId } = await acessoCriativos(context);
    const { marcarCriativoUsado } = await import("./mimo-criativos.server");
    await marcarCriativoUsado(context.supabase, empresaId, data.id);
  });

export const gerarCenarioMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => cenarioCriativoSchema.parse(v))
  .handler(async ({ data, context }) => {
    await exigirCriativos(context, "cenario", LIMITE_CENARIOS_HORA);
    const { gerarCenario } = await import("./mimo-criativos.server");
    return gerarCenario(data.cenario);
  });
