import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hojeMimo } from "./mimo-periodo";
import { contarFunil, intervaloDoPeriodo, intervaloHistorico } from "./mimo-sales-performance";

/** Funil do Tele-venda no período, o histórico dos 30 dias anteriores e os desafios do mês. Só a gestão. */
export const salesPerformanceMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ periodo: z.enum(["hoje", "ontem", "semana", "mes"]) }).strict())
  .handler(async ({ context, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const { empresaId, papel } = await exigirMimo(context.supabase, context.userId);
    if (papel !== "administrador" && papel !== "gestor") return { permitido: false as const };
    const periodo = intervaloDoPeriodo(data.periodo, hojeMimo());
    const historico = intervaloHistorico(periodo);
    const { lerMetasIndicadores } = await import("./mimo-metas-indicadores.functions");
    const { carregarFunil } = await import("./mimo-sales-performance.server");
    const [metas, { dados, negociacao }] = await Promise.all([
      lerMetasIndicadores(context, `${periodo.fim.slice(0, 7)}-01`),
      carregarFunil(context.supabase, empresaId, historico.inicio, periodo.fim),
    ]);
    return {
      permitido: true as const,
      periodo,
      atual: contarFunil(dados, periodo),
      historico: contarFunil(dados, historico),
      negociacao,
      metas,
    };
  });
