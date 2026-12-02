import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { documentoCreditoSchema, type ResultadoCredito } from "./mimo-credito";

export type RespostaCredito =
  | { disponivel: false; mensagem: string }
  | { disponivel: true; encontrado: false }
  | { disponivel: true; encontrado: true; resultado: ResultadoCredito };

/**
 * Consulta de crédito de um cliente pelo CNPJ/CPF, somente leitura no Omie. Revalida empresa
 * fixa, vínculo ativo e papel (administrador/gestor/administrativo) a cada chamada.
 */
export const consultarCreditoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(documentoCreditoSchema)
  .handler(async ({ context, data }): Promise<RespostaCredito> => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(context.supabase, context.userId);
    const { veFinanceiroOmie } = await import("./mimo-acesso");
    if (!veFinanceiroOmie(acesso.papel))
      throw Error("Acesso exclusivo à administração, gestão e administrativo.");
    const { configOmie } = await import("./mimo-omie.server");
    const cfg = configOmie();
    if (!cfg || cfg.empresaId !== acesso.empresaId) {
      const { MENSAGEM_OMIE_INDISPONIVEL } = await import("./mimo-inadimplencia.functions");
      return { disponivel: false, mensagem: MENSAGEM_OMIE_INDISPONIVEL };
    }
    const { consultarCreditoOmie } = await import("./mimo-credito.server");
    const { AcessoOmieError, LimiteOmieError } = await import("./mimo-inadimplencia.server");
    try {
      return { disponivel: true, ...(await consultarCreditoOmie(cfg, data.documento)) };
    } catch (erro) {
      if (erro instanceof AcessoOmieError || erro instanceof LimiteOmieError)
        return { disponivel: false, mensagem: erro.message };
      throw erro;
    }
  });
