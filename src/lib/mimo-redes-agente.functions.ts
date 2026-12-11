import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assumirRedesSchema, configurarRedesSchema } from "./mimo-redes-agente";

export const painelRedesMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { painelRedes } = await import("./mimo-redes-agente.server");
    return painelRedes(context);
  });

export const configurarRedesMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => configurarRedesSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { configurarRedes } = await import("./mimo-redes-agente.server");
    return configurarRedes(context, data);
  });

export const assumirConversaRedesMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => assumirRedesSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { assumirConversaRedes } = await import("./mimo-redes-agente.server");
    return assumirConversaRedes(context, data);
  });
