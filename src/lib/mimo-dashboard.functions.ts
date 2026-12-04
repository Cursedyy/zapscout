import { createServerFn } from '@tanstack/react-start';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { filtroDashboardSchema, calcularDashboard, limitesPeriodo, resumirMeses, type LeadDash, type MetricaDash } from '@/lib/mimo-dashboard';
import { limitesMes, mesesAnterioresMimo } from '@/lib/mimo-periodo';

import { ErroConsultaComercial, lerPaginasComerciais } from './mimo-comercial-paginacao';

const MAX = 20000;
type Contexto = { supabase: SupabaseClient<Database>; userId: string };

async function acessoDashboard(context: Contexto) {
  const { exigirMimo } = await import('@/lib/mimo-leads.server');
  const acesso = await exigirMimo(context.supabase, context.userId);
  const { vePainelGeral } = await import('@/lib/mimo-acesso');
  const pessoal = acesso.papel === 'vendedor';
  if (!pessoal && !vePainelGeral(acesso.papel)) return null;
  // Marketing não lê leads pelo próprio acesso: o servidor lê só colunas de coorte após conferir o cargo.
  const db = (acesso.papel === 'marketing' || acesso.papel === 'lider_marketing') ? (await import('@/integrations/supabase/client.server')).supabaseAdmin : context.supabase;
  return { acesso, pessoal, db };
}
type AcessoDashboard = NonNullable<Awaited<ReturnType<typeof acessoDashboard>>>;

/** Coorte de leads e linhas do Meta do período, com o mesmo escopo do dashboard. */
async function carregarDados(context: Contexto, { acesso, pessoal, db }: AcessoDashboard, periodo: { inicio: string; fim: string }) {
  const { de, ate } = limitesPeriodo(periodo);
  return Promise.all([
    (async () => {
      const leads: LeadDash[] = [];
      const rows = await lerPaginasComerciais((off, fim) => {
        let consulta = db.from('mimo_leads')
          .select('entrada_em,perfil,origem,campanha_origem,qualificacao,etapa,conversao_em,valor_pedido,saida:mimo_whatsapp_eventos(contato_em),contato:mimo_lead_historico(created_at),qualificado:mimo_lead_historico(created_at)', { count: 'exact' })
          .eq('empresa_id', acesso.empresaId).gte('entrada_em', de).lte('entrada_em', ate)
          .eq('saida.empresa_id', acesso.empresaId).eq('saida.direcao', 'enviada')
          .order('contato_em', { referencedTable: 'saida' }).limit(1, { referencedTable: 'saida' })
          .eq('contato.empresa_id', acesso.empresaId).in('contato.atual->>etapa', ['contato_realizado', 'em_negociacao', 'pedido_fechado'])
          .order('created_at', { referencedTable: 'contato' }).limit(1, { referencedTable: 'contato' })
          .eq('qualificado.empresa_id', acesso.empresaId).eq('qualificado.atual->>qualificacao', 'qualificado')
          .order('created_at', { referencedTable: 'qualificado' }).limit(1, { referencedTable: 'qualificado' });
        if (pessoal) consulta = consulta.eq('responsavel_id', context.userId);
        return consulta.order('id').range(off, fim);
      }, MAX);
      for (const { saida, contato, qualificado, ...lead } of rows) {
        const datasContato = [saida[0]?.contato_em, contato[0]?.created_at].filter((d): d is string => !!d);
        leads.push({ ...lead, valor_pedido: lead.valor_pedido === null ? null : Number(lead.valor_pedido),
          atendimento_em: datasContato.sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null,
          qualificacao_em: qualificado[0]?.created_at ?? null });
      }
      return leads;
    })(),
    (async () => {
      if (pessoal) return [] as MetricaDash[];
      const rows = await lerPaginasComerciais((off, fim) => context.supabase.from('mimo_meta_ads_metricas')
        .select('data_inicio,data_fim,campanha,investimento,leads_meta', { count: 'exact' })
        .eq('empresa_id', acesso.empresaId).lte('data_inicio', periodo.fim).gte('data_fim', periodo.inicio).order('id').range(off, fim), MAX);
      const metricas: MetricaDash[] = rows.map(r => ({ ...r, investimento: r.investimento === null ? null : Number(r.investimento), leads_meta: r.leads_meta === null ? null : Number(r.leads_meta) }));
      return metricas;
    })(),
  ]);
}

export const dashboardMimo = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(v => filtroDashboardSchema.parse(v))
  .handler(async ({ data, context }) => {
    const a = await acessoDashboard(context);
    if (!a) return { permitido: false as const };
    const { acesso, pessoal, db } = a;
    const [leads, metricas] = await carregarDados(context, a, data);
    const { de, ate } = limitesPeriodo(data);
    let retorno = null;
    let avisoRetorno: string | null = null;
    if (!pessoal) {
      try {
        const { carregarRetornoCampanhas } = await import('./mimo-dashboard-retorno.server');
        retorno = await carregarRetornoCampanhas(context.supabase, db, acesso, data, de, ate);
      } catch (erro) {
        avisoRetorno = erro instanceof ErroConsultaComercial
          ? erro.message
          : 'Não foi possível carregar o retorno por campanha. Tente novamente.';
      }
    }
    const painel = calcularDashboard(data, leads, metricas);
    // Linha "Pedidos fechados" do gráfico: pedidos reais do Tira-pedido por dia (gestão). Os indicadores
    // de coorte continuam como estão; vendedor e marketing seguem com a contagem antiga.
    let pedidosDoTira = false;
    if (acesso.papel === 'administrador' || acesso.papel === 'gestor') {
      try {
        const { pedidosContadosPorDataMimo } = await import('./mimo-vendas-mensais.functions');
        const porDia = await pedidosContadosPorDataMimo(context.supabase, acesso.empresaId, data.inicio, data.fim);
        const porChave = new Map<string, number>();
        const mensal = painel.granularidade === 'mes';
        for (const [dia, n] of Object.entries(porDia)) {
          const k = mensal ? dia.slice(0, 7) : dia;
          porChave.set(k, (porChave.get(k) ?? 0) + n);
        }
        for (const p of painel.serie) p.pedidos = porChave.get(p.periodo) ?? 0;
        pedidosDoTira = true;
      } catch { /* sem os pedidos, fica a contagem dos leads */ }
    }
    return { permitido: true as const, escopo: pessoal ? 'pessoal' as const : 'empresa' as const, ...painel, pedidosDoTira, retorno, avisoRetorno };
  });

/** Quantos meses fechados aparecem em miniatura no dashboard. */
export const MESES_HISTORICO = 6;

/**
 * Resumo dos meses fechados, recalculado dos dados guardados (leads, Meta e vendas diárias):
 * cada mês usa a mesma coorte e as mesmas regras do dashboard daquele período.
 */
export const historicoMensalMimo = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const a = await acessoDashboard(context);
    if (!a) return { permitido: false as const };
    const competencias = mesesAnterioresMimo(MESES_HISTORICO);
    const periodo = { inicio: competencias[competencias.length - 1], fim: limitesMes(competencias[0]).fim };
    const [leads, metricas] = await carregarDados(context, a, periodo);
    let vendas: unknown[] = [];
    let pedidos: Record<string, number> = {};
    if (a.acesso.papel === 'administrador' || a.acesso.papel === 'gestor') {
      // Vendas diárias são só da gestão; a leitura passa pela RLS de quem consulta.
      const r = await (context.supabase as unknown as SupabaseClient).from('mimo_vendas_mensais')
        .select('competencia,demonstrativo,ajustes').eq('empresa_id', a.acesso.empresaId)
        .gte('competencia', periodo.inicio).lte('competencia', competencias[0]);
      if (!r.error) {
        vendas = r.data ?? [];
        // Sem os pedidos o mês sairia menor que na tabela; nesse caso fica sem vendas.
        try {
          const { pedidosPorDataMimo } = await import('./mimo-vendas-mensais.functions');
          pedidos = await pedidosPorDataMimo(context.supabase, a.acesso.empresaId, periodo.inicio, periodo.fim);
        } catch { vendas = []; }
      }
    }
    return { permitido: true as const, escopo: a.pessoal ? 'pessoal' as const : 'empresa' as const, meses: resumirMeses(competencias, leads, metricas, vendas, pedidos) };
  });
