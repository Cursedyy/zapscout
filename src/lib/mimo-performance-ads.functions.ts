import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ErroConsultaComercial } from "./mimo-comercial-paginacao";
import { limitesPeriodo } from "./mimo-dashboard";
import { competenciaMetaSchema } from "./mimo-metas-indicadores";
import {
  ATALHOS_ADS,
  periodoAds,
  type CampanhaAds,
} from "./mimo-performance-ads";
import { intervaloDoPeriodo, intervaloHistorico, type Intervalo } from "./mimo-sales-performance";
import { hojeMimo } from "./mimo-periodo";
import type { RetornoCampanhas } from "./mimo-retorno-campanhas";

/**
 * Leads marcados "Meta Ads" no CRM sem campanha provada pelo clique viram uma linha própria, para o
 * faturamento deles contar no tráfego pago. O gasto já está nas campanhas, então alcance, impressões e
 * investimento ficam zerados aqui.
 */
function semCampanha(m: RetornoCampanhas["metaSemCampanha"]): CampanhaAds[] {
  if (m.leads === 0) return [];
  return [{
    identidade: "meta-sem-campanha",
    campanha: "Meta Ads sem campanha identificada",
    alcance: 0,
    impressoes: 0,
    investimento: 0,
    faturamento: m.receita,
    capturados: m.leads,
    qualificados: m.qualificados,
    convertidos: m.clientes,
  }];
}

/**
 * Painel "Performance Meta Ads - Televendas" (planilha modelo de dez/2026) de um mês ou de um atalho do Tele-venda (último dia útil, 7 dias, mês até ontem), sempre até ontem,
 * mais as campanhas dos 60 dias anteriores para o histórico.
 * Mesmo acesso e mesma leitura do Retorno por campanha do Tráfego pago (só campanhas captadas; marketing
 * segue sem pedidos, logo sem faturamento e convertidos). As metas ads_* vêm de mimo_metas_indicadores.
 */
export const performanceMetaAdsMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.union([
      z.object({ competencia: competenciaMetaSchema }).strict(),
      z.object({ periodo: z.enum(ATALHOS_ADS) }).strict(),
    ]),
  )
  .handler(async ({ context, data }) => {
    const { acessoDashboard } = await import("./mimo-dashboard.functions");
    const a = await acessoDashboard(context);
    if (!a || a.pessoal) return { permitido: false as const };
    const { lerMetasIndicadores } = await import("./mimo-metas-indicadores.functions");
    const hoje = hojeMimo();
    const periodo =
      "competencia" in data
        ? periodoAds(data.competencia, hoje)
        : { ...intervaloDoPeriodo(data.periodo, hoje), fechado: false };
    // A meta é a do mês em que o período termina.
    const competencia = "competencia" in data ? data.competencia : `${periodo!.fim.slice(0, 7)}-01`;
    const metas = await lerMetasIndicadores(context, competencia);

    let campanhas: CampanhaAds[] | null = null;
    let pedidosDisponiveis = false;
    let linhasParciais = 0;
    let leadsSemCampanha = 0;
    let aviso: string | null = null;
    let historico: CampanhaAds[] | null = null;
    if (periodo) {
      const { carregarRetornoCampanhas } = await import("./mimo-dashboard-retorno.server");
      const ler = async ({ inicio, fim }: Intervalo) => {
        const filtro = { inicio, fim, campanha: "", origem: "" as const };
        const { de, ate } = limitesPeriodo(filtro);
        const retorno = await carregarRetornoCampanhas(context.supabase, a.db, a.acesso, filtro, de, ate, a.eventosDb);
        return {
          retorno,
          campanhas: retorno.campanhas.map(
            (c): CampanhaAds => ({
              identidade: c.identidade,
              campanha: c.campanha,
              alcance: c.alcance,
              impressoes: c.impressoes,
              faturamento: c.receitaAtribuida,
              investimento: c.investimento,
              capturados: c.leadsCrm,
              qualificados: c.qualificados,
              convertidos: c.leadsComPedido,
            }),
          ).concat(semCampanha(retorno.metaSemCampanha)),
        };
      };
      // Os 60 dias anteriores só alimentam o "antes": se falharem, ele fica em branco. Vão por campanha
      // para o histórico acompanhar as campanhas marcadas na tela.
      const antes = ler(intervaloHistorico(periodo)).then(
        (h) => h.campanhas,
        () => null,
      );
      try {
        const atual = await ler(periodo);
        campanhas = atual.campanhas;
        pedidosDisponiveis = atual.retorno.avisos.pedidosDisponiveis;
        linhasParciais = atual.retorno.avisos.parciais;
        leadsSemCampanha = atual.retorno.naoAtribuidos.leads - atual.retorno.metaSemCampanha.leads;
      } catch (erro) {
        aviso =
          erro instanceof ErroConsultaComercial
            ? erro.message
            : "Não foi possível carregar o retorno por campanha. Tente novamente.";
      }
      historico = await antes;
    }
    return {
      permitido: true as const,
      competencia,
      periodo,
      metas,
      campanhas,
      historico,
      pedidosDisponiveis,
      linhasParciais,
      leadsSemCampanha,
      aviso,
    };
  });
