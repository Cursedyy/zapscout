import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { documentoAnaliseSchema } from "./mimo-credito-historico";
import type {
  EmpresaReceita,
  FonteConsulta,
  HistoricoPainel,
  Parecer,
  RespostaOmieFonte,
  Sancao,
} from "./mimo-credito-fontes";

export const consultaPreVendaSchema = z.object({
  documento: documentoAnaliseSchema,
  /** Centavos do pedido pretendido (opcional). */
  valor: z.number().int().positive().max(100_000_000_00).nullable().default(null),
  cepEntrega: z
    .string()
    .trim()
    .max(12)
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => v === "" || v.length === 8, "CEP de entrega com 8 dígitos.")
    .transform((v) => v || null)
    .nullable()
    .default(null),
});

export type ResultadoPreVenda = {
  documento: string;
  consultadoEm: string;
  receita: FonteConsulta<EmpresaReceita> | null;
  sancoes: FonteConsulta<Sancao[]>;
  omie: FonteConsulta<RespostaOmieFonte> | null;
  painel: FonteConsulta<HistoricoPainel>;
  parecer: Parecer;
};

const MAX_PEDIDOS_LIDOS = 2000;

/**
 * Consulta antes da venda: Receita (CNPJ), sanções CEIS/CNEP, pedidos do painel e, para
 * administração/gestão/administrativo, a situação no Omie. Somente leitura; nada é gravado.
 * Vendedores veem as fontes públicas e os pedidos (mesma visão compartilhada do painel), sem Omie.
 */
export const consultarPreVendaMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => consultaPreVendaSchema.parse(v))
  .handler(async ({ context, data }): Promise<ResultadoPreVenda> => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(context.supabase, context.userId);
    const { veAnaliseCredito, veFinanceiroOmie } = await import("./mimo-acesso");
    if (!veAnaliseCredito(acesso.papel))
      throw Error("Acesso exclusivo à administração, gestão, administrativo e vendedores.");
    const { consultarReceita, consultarSancoes } = await import("./mimo-credito-fontes.server");
    const { historicoPedidosDoDocumento, parecerCredito } = await import("./mimo-credito-fontes");
    const { hojeSaoPaulo } = await import("./mimo-inadimplencia");
    const agora = new Date();
    const doc = data.documento;

    const painel = (async (): Promise<FonteConsulta<HistoricoPainel>> => {
      const r = await context.supabase
        .from("mimo_tira_pedidos_seguros")
        .select("numero,status,total,created_at,documento")
        .eq("empresa_id", acesso.empresaId)
        .order("numero", { ascending: false })
        .limit(MAX_PEDIDOS_LIDOS);
      if (r.error) return { estado: "erro", motivo: "não foi possível ler os pedidos do painel." };
      return { estado: "ok", dados: historicoPedidosDoDocumento(r.data ?? [], doc) };
    })();

    const omie = (async (): Promise<FonteConsulta<RespostaOmieFonte> | null> => {
      if (!veFinanceiroOmie(acesso.papel)) return null;
      const { configOmie } = await import("./mimo-omie.server");
      const cfg = configOmie();
      if (!cfg || cfg.empresaId !== acesso.empresaId)
        return { estado: "indisponivel", motivo: "o Omie não está configurado no servidor." };
      const { consultarCreditoOmie } = await import("./mimo-credito.server");
      try {
        return { estado: "ok", dados: await consultarCreditoOmie(cfg, doc) };
      } catch (erro) {
        return {
          estado: "erro",
          motivo:
            erro instanceof Error && erro.message ? erro.message : "falha na consulta ao Omie.",
        };
      }
    })();

    const [receita, sancoes, pedidos, situacaoOmie] = await Promise.all([
      doc.length === 14 ? consultarReceita(doc) : Promise.resolve(null),
      consultarSancoes(doc),
      painel,
      omie,
    ]);
    const parecer = parecerCredito({
      documento: doc,
      valor: data.valor,
      cepEntrega: data.cepEntrega,
      hoje: hojeSaoPaulo(agora),
      receita,
      sancoes,
      omie: situacaoOmie,
      painel: pedidos,
    });
    return {
      documento: doc,
      consultadoEm: agora.toISOString(),
      receita,
      sancoes,
      omie: situacaoOmie,
      painel: pedidos,
      parecer,
    };
  });
