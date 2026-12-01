import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { podeAbrirPagina } from "./mimo-acesso";
import { filtroMercadoSchema } from "./mimo-mercado";

export const consultarMercadoMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(filtroMercadoSchema)
  .handler(async ({ context: { supabase, userId }, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(supabase, userId);
    if (!podeAbrirPagina(acesso.papel, "/mimo/mercado")) throw new Error("Acesso negado.");
    // Dados públicos do IBGE ficam só no servidor para não pesar no navegador.
    const [{ calcularMercado }, { default: dados }] = await Promise.all([
      import("./mimo-mercado"),
      import("./mimo-mercado-dados.json"),
    ]);
    return calcularMercado(dados as unknown as Parameters<typeof calcularMercado>[0], data);
  });
