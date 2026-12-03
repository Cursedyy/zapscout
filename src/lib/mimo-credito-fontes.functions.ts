import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { documentoAnaliseSchema } from "./mimo-credito-historico";
import type {
  ConsultaDividaAtiva,
  DossieBiro,
  EmpresaReceita,
  FonteConsulta,
  HistoricoPainel,
  Parecer,
  RespostaOmieFonte,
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
  /** Inclui o birô de crédito (consulta paga). Só administração, gestão e administrativo. */
  biro: z.boolean().default(false),
});

export type ResultadoPreVenda = {
  documento: string;
  consultadoEm: string;
  receita: FonteConsulta<EmpresaReceita> | null;
  /** Dívida ativa da União (CNPJ); `null` para CPF. */
  pgfn: FonteConsulta<ConsultaDividaAtiva> | null;
  omie: FonteConsulta<RespostaOmieFonte> | null;
  painel: FonteConsulta<HistoricoPainel>;
  /** `null` quando o birô não foi pedido nesta consulta. */
  biro: FonteConsulta<DossieBiro> | null;
  /** O papel pode pedir o birô e o token está configurado no servidor. */
  podeConsultarBiro: boolean;
  biroConfigurado: boolean;
  parecer: Parecer;
};

const MAX_PEDIDOS_LIDOS = 2000;

/**
 * Consulta antes da venda: Receita (CNPJ), pedidos do painel e, para administração/gestão/
 * administrativo, a situação no Omie e — só quando pedido — o birô (Direct Data, pago por
 * consulta). Somente leitura; nada é gravado. Vendedores veem Receita e pedidos.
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
    if (data.biro && !veFinanceiroOmie(acesso.papel))
      throw Error("Só administração, gestão e administrativo consultam o birô (consulta paga).");
    const { biroConfigurado, consultarBiro, consultarDividaAtiva, consultarReceita } =
      await import("./mimo-credito-fontes.server");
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

    const [receita, pgfn, pedidos, situacaoOmie, biro] = await Promise.all([
      doc.length === 14 ? consultarReceita(doc) : Promise.resolve(null),
      doc.length === 14 ? consultarDividaAtiva(doc) : Promise.resolve(null),
      painel,
      omie,
      data.biro ? consultarBiro(doc) : Promise.resolve(null),
    ]);
    const parecer = parecerCredito({
      documento: doc,
      valor: data.valor,
      cepEntrega: data.cepEntrega,
      hoje: hojeSaoPaulo(agora),
      receita,
      pgfn,
      omie: situacaoOmie,
      painel: pedidos,
      biro,
    });
    return {
      documento: doc,
      consultadoEm: agora.toISOString(),
      receita,
      pgfn,
      omie: situacaoOmie,
      painel: pedidos,
      biro,
      podeConsultarBiro: veFinanceiroOmie(acesso.papel),
      biroConfigurado: biroConfigurado(),
      parecer,
    };
  });
