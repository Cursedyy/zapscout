import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { aposentarChipSchema, configurarChipSchema } from "./mimo-central-disparos";

/** Central de disparos: administrador e gestor veem; só o administrador altera. */
export const painelCentralDisparosMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { painelCentral } = await import("./mimo-central-disparos.server");
    return painelCentral(context);
  });

export const statusChipsCentralMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { statusChipsCentral } = await import("./mimo-central-disparos.server");
    return statusChipsCentral(context);
  });

export const configurarChipCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => configurarChipSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { configurarChipCentral } = await import("./mimo-central-disparos.server");
    return configurarChipCentral(context, data);
  });

export const aposentarChipCentralMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => aposentarChipSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { aposentarChipCentral } = await import("./mimo-central-disparos.server");
    return aposentarChipCentral(context, data);
  });
