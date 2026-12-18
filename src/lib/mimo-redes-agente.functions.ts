import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  assumirRedesSchema,
  autorizarRedesSchema,
  configurarRedesSchema,
  responderRedesSchema,
} from "./mimo-redes-agente";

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

export const autorizarConversaRedesMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => autorizarRedesSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { autorizarConversaRedes } = await import("./mimo-redes-agente.server");
    return autorizarConversaRedes(context, data);
  });

export const responderConversaRedesMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => responderRedesSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { responderConversaRedes } = await import("./mimo-redes-agente.server");
    return responderConversaRedes(context, data);
  });
