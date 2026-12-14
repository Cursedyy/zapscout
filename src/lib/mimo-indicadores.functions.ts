import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { calcularDashboard } from "./mimo-dashboard";
import { diasDaCompetencia, levarParaLinhas, type DiaIndicadores } from "./mimo-indicadores";
import { competenciaMetaSchema } from "./mimo-metas-indicadores";
import { hojeMimo, limitesMes } from "./mimo-periodo";
import { calcularVendasMensais, feriadosNacionais, INICIO_PEDIDOS_NO_REALIZADO } from "./mimo-vendas-mensais";

/**
 * Indicadores de Tele Vendas de um mês, um dia por linha, no formato das planilhas modelo (dez/2026).
 * Só a gestão (mesma regra das Vendas diárias). Cada número vem da fonte que o painel já usa:
 * faturamento = Vendas diárias; clientes = pedidos do Tira-pedido contados nas vendas; investimento =
 * campanhas captadas do Meta; leads capturados, qualificados e convertidos = a mesma coorte do Dashboard.
 */
export const indicadoresTelevendasMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ competencia: competenciaMetaSchema }).strict())
  .handler(async ({ context, data: { competencia } }) => {
    const { acessoDashboard, carregarDados } = await import("./mimo-dashboard.functions");
    const a = await acessoDashboard(context);
    if (!a || (a.acesso.papel !== "administrador" && a.acesso.papel !== "gestor"))
      return { permitido: false as const };
    const { empresaId } = a.acesso;
    const hoje = hojeMimo();
    const { inicio, fim } = limitesMes(competencia);
    const futuro = inicio > hoje;

    const { lerMetasIndicadores } = await import("./mimo-metas-indicadores.functions");
    const metas = await lerMetasIndicadores(context, competencia);

    // Faturamento: a mesma tabela das Vendas diárias (meta do mês, lançamentos e pedidos do Tira-pedido).
    const { pedidosPorDataMimo, pedidosContadosPorDataMimo } = await import("./mimo-vendas-mensais.functions");
    const registro = await (context.supabase as unknown as SupabaseClient)
      .from("mimo_vendas_mensais")
      .select("competencia,demonstrativo,ajustes")
      .eq("empresa_id", empresaId)
      .eq("competencia", competencia)
      .maybeSingle();
    if (registro.error) throw Error("Não foi possível carregar as vendas diárias do mês.");
    const [somas, contagem] = futuro
      ? [{}, {}]
      : await Promise.all([
          pedidosPorDataMimo(context.supabase, empresaId, inicio, fim),
          pedidosContadosPorDataMimo(context.supabase, empresaId, inicio, fim),
        ]);
    const vendas = registro.data ? calcularVendasMensais(registro.data, somas, hoje) : null;
    const linhasVendas = new Map((vendas?.semanas ?? []).flatMap((s) => s.dias).map((d) => [d.data, d]));
    // Os pedidos de fim de semana acompanham o faturamento: vão para a próxima linha das Vendas diárias.
    const clientes =
      vendas && competencia >= INICIO_PEDIDOS_NO_REALIZADO
        ? levarParaLinhas([...linhasVendas.keys()], contagem, competencia.slice(0, 8))
        : new Map(Object.entries(contagem));

    // Leads e investimento: mesma coorte e mesmas regras do Dashboard do período.
    const investimento = new Map<string, number>();
    const leads = new Map<string, { capturados: number; qualificados: number; convertidos: number }>();
    if (!futuro) {
      const filtro = { inicio, fim, campanha: "", origem: "" as const };
      const [coorte, metricas] = await carregarDados(context, a, filtro);
      const painel = calcularDashboard(filtro, coorte, metricas);
      for (const p of painel.serie) {
        investimento.set(p.periodo, Math.round(p.investimento * 100));
        leads.set(p.periodo, { capturados: p.leads, qualificados: 0, convertidos: 0 });
      }
      for (const p of painel.evolucaoClientes) {
        const l = leads.get(p.periodo);
        if (l) { l.qualificados = p.qualificados; l.convertidos = p.convertidos; }
      }
    }

    const feriados = feriadosNacionais(Number(competencia.slice(0, 4)));
    const dias: DiaIndicadores[] = diasDaCompetencia(competencia).map((dia) => {
      const linha = linhasVendas.get(dia);
      const semana = new Date(`${dia}T00:00:00Z`).getUTCDay();
      return {
        data: dia,
        util: linha ? !linha.feriado : semana !== 0 && semana !== 6 && !feriados.has(dia),
        // A meta original do dia: somar os dias redistribuídos passaria da meta do mês.
        faturamentoOrcado: linha?.orcadoOriginal ?? 0,
        faturamentoRealizado: linha?.realizado ?? 0,
        investimento: investimento.get(dia) ?? 0,
        clientes: clientes.get(dia) ?? 0,
        capturados: leads.get(dia)?.capturados ?? 0,
        qualificados: leads.get(dia)?.qualificados ?? 0,
        convertidos: leads.get(dia)?.convertidos ?? 0,
      };
    });
    return { permitido: true as const, competencia, hoje, temVendas: !!vendas, dias, metas };
  });
