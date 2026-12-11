import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { configurarAquecimentoSchema } from "./mimo-aquecimento";

export const painelAquecimentoMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { painelAquecimento } = await import("./mimo-aquecimento.server");
    return painelAquecimento(context);
  });

export const configurarAquecimentoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => configurarAquecimentoSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { configurarAquecimento } = await import("./mimo-aquecimento.server");
    return configurarAquecimento(context, data);
  });
