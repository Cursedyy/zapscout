import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hojeMimo } from "./mimo-periodo";
import { whatsappsParados, type WhatsappParado } from "./mimo-whatsapp-parado";

/** WhatsApps de vendedor que pararam de registrar conversas. Só a gestão. */
export const whatsappsParadosMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<WhatsappParado[]> => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const { empresaId, papel } = await exigirMimo(context.supabase, context.userId);
    if (papel !== "administrador" && papel !== "gestor") return [];
    const { whatsappsDosVendedores } = await import("./mimo-whatsapp-parado.server");
    return whatsappsParados(await whatsappsDosVendedores(empresaId), hojeMimo());
  });
