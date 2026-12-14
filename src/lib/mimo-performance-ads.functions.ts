import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ErroConsultaComercial } from "./mimo-comercial-paginacao";
import { limitesPeriodo } from "./mimo-dashboard";
import { competenciaMetaSchema } from "./mimo-metas-indicadores";
import { periodoAds, type CampanhaAds } from "./mimo-performance-ads";
import { hojeMimo } from "./mimo-periodo";

/**
 * Painel "Performance Meta Ads - Televendas" (planilha modelo de dez/2026) de um mês, acumulado até ontem.
 * Mesmo acesso e mesma leitura do Retorno por campanha do Tráfego pago (só campanhas captadas; marketing
 * segue sem pedidos, logo sem faturamento e convertidos). As metas ads_* vêm de mimo_metas_indicadores.
 */
export const performanceMetaAdsMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ competencia: competenciaMetaSchema }).strict())
  .handler(async ({ context, data: { competencia } }) => {
    const { acessoDashboard } = await import("./mimo-dashboard.functions");
    const a = await acessoDashboard(context);
    if (!a || a.pessoal) return { permitido: false as const };
    const { lerMetasIndicadores } = await import("./mimo-metas-indicadores.functions");
    const metas = await lerMetasIndicadores(context, competencia);
    const periodo = periodoAds(competencia, hojeMimo());

    let campanhas: CampanhaAds[] | null = null;
    let pedidosDisponiveis = false;
    let linhasParciais = 0;
    let leadsSemCampanha = 0;
    let aviso: string | null = null;
    if (periodo) {
      try {
        const filtro = { inicio: periodo.inicio, fim: periodo.fim, campanha: "", origem: "" as const };
        const { de, ate } = limitesPeriodo(filtro);
        const { carregarRetornoCampanhas } = await import("./mimo-dashboard-retorno.server");
        const retorno = await carregarRetornoCampanhas(context.supabase, a.db, a.acesso, filtro, de, ate, a.eventosDb);
        campanhas = retorno.campanhas.map((c) => ({
          identidade: c.identidade,
          campanha: c.campanha,
          alcance: c.alcance,
          impressoes: c.impressoes,
          faturamento: c.receitaAtribuida,
          investimento: c.investimento,
          capturados: c.leadsCrm,
          qualificados: c.qualificados,
          convertidos: c.leadsComPedido,
        }));
        pedidosDisponiveis = retorno.avisos.pedidosDisponiveis;
        linhasParciais = retorno.avisos.parciais;
        leadsSemCampanha = retorno.naoAtribuidos.leads;
      } catch (erro) {
        aviso =
          erro instanceof ErroConsultaComercial
            ? erro.message
            : "Não foi possível carregar o retorno por campanha. Tente novamente.";
      }
    }
    return {
      permitido: true as const,
      competencia,
      periodo,
      metas,
      campanhas,
      pedidosDisponiveis,
      linhasParciais,
      leadsSemCampanha,
      aviso,
    };
  });
