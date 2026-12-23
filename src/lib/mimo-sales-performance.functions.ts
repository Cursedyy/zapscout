import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Funil do Tele-venda num período, o histórico dos 60 dias anteriores e as metas do mês (usado pelo Mimus). */
export const salesPerformanceMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ periodo: z.enum(["hoje", "ontem", "semana", "mes"]) }).strict())
  .handler(async ({ context, data: { periodo } }) => {
    const { lerFunil } = await import("./mimo-sales-performance.server");
    const funil = await lerFunil(context, [periodo]);
    if (!funil) return { permitido: false as const };
    return {
      permitido: true as const,
      ...funil.periodos[periodo],
      negociacao: funil.negociacao,
    };
  });

/** Os quatro períodos de uma vez: na tela, trocar de período não consulta de novo. */
export const funilPeriodosMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { lerFunil } = await import("./mimo-sales-performance.server");
    const funil = await lerFunil(context, ["hoje", "ontem", "semana", "mes"]);
    return funil ? { permitido: true as const, ...funil } : { permitido: false as const };
  });
