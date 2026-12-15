import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Indicadores do piloto A×B (16 a 18/12/2026). Só a gestão. */
export const pilotoABMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const { empresaId, papel } = await exigirMimo(context.supabase, context.userId);
    if (papel !== "administrador" && papel !== "gestor") return { permitido: false as const };
    const { carregarPilotoAB } = await import("./mimo-piloto-ab.server");
    return { permitido: true as const, ...(await carregarPilotoAB(context.supabase, empresaId)) };
  });
