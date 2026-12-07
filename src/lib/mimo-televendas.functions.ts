import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { competenciaDreSchema } from "./mimo-televendas-dre";
import { salvarTelevendasSchema, validarTelevendasSchema } from "./mimo-televendas";
export const consultarTelevendas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => competenciaDreSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { consultarTele } = await import("./mimo-televendas.server");
    return consultarTele(context, data);
  });
export const salvarTelevendas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => salvarTelevendasSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { salvarTele } = await import("./mimo-televendas.server");
    return salvarTele(context, data);
  });
export const validarTelevendas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => validarTelevendasSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { validarTele } = await import("./mimo-televendas.server");
    return validarTele(context, data);
  });
