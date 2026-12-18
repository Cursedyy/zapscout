import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { podeAbrirPagina } from "./mimo-acesso";
import { filtroMercadoSchema } from "./mimo-mercado";
import { buscaNovoProdutoSchema } from "./mimo-novos-produtos";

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

/** Produtos ativos do catálogo MiMo com a categoria de mercado de cada um: produto novo entra sozinho. */
export const produtosMercadoMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context: { supabase, userId } }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(supabase, userId);
    if (!podeAbrirPagina(acesso.papel, "/mimo/mercado")) throw new Error("Acesso negado.");
    const [{ produtosMercado }, { CATALOGO, produtoSchema }, { tiraClient }, { supabaseAdmin }, { z }] =
      await Promise.all([
        import("./mimo-mercado"),
        import("./mimo-pedido"),
        import("./mimo-pedido-db"),
        import("@/integrations/supabase/client.server"),
        import("zod"),
      ]);
    // Marketing não lê o Tira-pedido; aqui saem só nome, linha e preço de tabela (nunca custo).
    const config = await tiraClient(supabaseAdmin)
      .from("mimo_tira_config")
      .select("catalogo")
      .eq("empresa_id", acesso.empresaId)
      .maybeSingle();
    const ausente = config.error?.code === "PGRST205" || config.error?.code === "42P01";
    if (config.error && !ausente) throw new Error("Não foi possível carregar o catálogo de produtos.");
    const catalogo = config.data ? z.array(produtoSchema).parse(config.data.catalogo) : CATALOGO;
    return produtosMercado(catalogo);
  });

/** Preços de vitrine (Google Shopping) de produtos que a MiMo ainda não tem. */
export const buscarNovoProdutoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(buscaNovoProdutoSchema)
  .handler(async ({ context: { supabase, userId }, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(supabase, userId);
    if (!podeAbrirPagina(acesso.papel, "/mimo/mercado")) throw new Error("Acesso negado.");
    const { buscarOfertas } = await import("./mimo-novos-produtos.server");
    return buscarOfertas(data.produto, userId);
  });

/** Estudo de mercado com dados públicos da Scanntech e da NielsenIQ, sempre com as fontes. */
export const estudarNovoProdutoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(buscaNovoProdutoSchema)
  .handler(async ({ context: { supabase, userId }, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(supabase, userId);
    if (!podeAbrirPagina(acesso.papel, "/mimo/mercado")) throw new Error("Acesso negado.");
    const { estudarMercado } = await import("./mimo-estudo-mercado.server");
    return estudarMercado(data.produto, userId);
  });
