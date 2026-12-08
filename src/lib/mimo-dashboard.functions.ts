import { createServerFn } from '@tanstack/react-start';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { filtroDashboardSchema, calcularDashboard, limitesPeriodo, resumirMeses, type LeadDash, type MetricaDash } from '@/lib/mimo-dashboard';
import { limitesMes, mesesAnterioresMimo } from '@/lib/mimo-periodo';

import { ErroConsultaComercial, lerPaginasComerciais } from './mimo-comercial-paginacao';

const MAX = 20000;
type Contexto = { supabase: SupabaseClient<Database>; userId: string };

export async function acessoDashboard(context: Contexto) {
  const { exigirMimo } = await import('@/lib/mimo-leads.server');
  const acesso = await exigirMimo(context.supabase, context.userId);
  const { vePainelGeral } = await import('@/lib/mimo-acesso');
  const pessoal = acesso.papel === 'vendedor';
  if (!pessoal && !vePainelGeral(acesso.papel)) return null;
  // Marketing não lê leads pelo próprio acesso: o servidor lê só colunas de coorte após conferir o cargo.
  const db = (acesso.papel === 'marketing' || acesso.papel === 'lider_marketing') ? (await import('@/integrations/supabase/client.server')).supabaseAdmin : context.supabase;
  return { acesso, pessoal, db };
}
export type AcessoDashboard = NonNullable<Awaited<ReturnType<typeof acessoDashboard>>>;

/** Coorte de leads e linhas do Meta do período, com o mesmo escopo do dashboard. */
export async function carregarDados(context: Contexto, { acesso, pessoal, db }: AcessoDashboard, periodo: { inicio: string; fim: string }) {
  const { de, ate } = limitesPeriodo(periodo);
  return Promise.all([
    (async () => {
      const leads: LeadDash[] = [];
      const rows = await lerPaginasComerciais((off, fim) => {
        let consulta = db.from('mimo_leads')
          .select('id,entrada_em,perfil,origem,campanha_origem,qualificacao,etapa,conversao_em,valor_pedido,saida:mimo_whatsapp_eventos(contato_em),contato:mimo_lead_historico(created_at),qualificado:mimo_lead_historico(created_at)', { count: 'exact' })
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
      const { campanhasDesativadas, somenteCaptadas } = await import('./mimo-meta-captacao.server');
      const desativadas = await campanhasDesativadas(context.supabase, acesso.empresaId);
      const rows = await lerPaginasComerciais((off, fim) => context.supabase.from('mimo_meta_ads_metricas')
        .select('chave,data_inicio,data_fim,campanha,investimento,leads_meta', { count: 'exact' })
        .eq('empresa_id', acesso.empresaId).lte('data_inicio', periodo.fim).gte('data_fim', periodo.inicio).order('id').range(off, fim), MAX);
      const metricas: MetricaDash[] = somenteCaptadas(rows, desativadas).map(({ chave: _c, ...r }) => ({ ...r, investimento: r.investimento === null ? null : Number(r.investimento), leads_meta: r.leads_meta === null ? null : Number(r.leads_meta) }));
      return metricas;
    })(),
  ]);
}

const STATUS_VENDIDOS = ['confirmado', 'faturado', 'enviado', 'entregue'];
/** Primeira confirmação de pedido (sem amostras) de cada lead, no intervalo do período. */
export async function primeirasConfirmacoes(supabase: SupabaseClient<Database>, empresaId: string, de: string, ate: string) {
  const { comercialV2 } = await import('./mimo-comercial-v2-db');
  const pedidos = (await lerPaginasComerciais((off, fim) => comercialV2(supabase).from('mimo_pedidos_conversao')
    .select('id,lead_id,status,primeira_confirmacao', { count: 'exact' })
    .eq('empresa_id', empresaId).gte('primeira_confirmacao', de).lte('primeira_confirmacao', ate)
    .order('id').range(off, fim), MAX))
    .filter(p => STATUS_VENDIDOS.includes(p.status) && !!p.primeira_confirmacao);
  const porLead = new Map<string, string>();
  if (!pedidos.length) return porLead;
  const { tiraClient } = await import('./mimo-pedido-db');
  const { contaNasVendas } = await import('./mimo-pedido');
  const amostras = new Set<string>();
  for (let i = 0; i < pedidos.length; i += 200) {
    const r = await tiraClient(supabase).from('mimo_tira_pedidos_seguros').select('id,amostra:documento->>amostra')
      .eq('empresa_id', empresaId).in('id', pedidos.slice(i, i + 200).map(p => p.id));
    if (r.error) throw Error('Não foi possível ler os pedidos.');
    for (const p of (r.data ?? []) as unknown as { id: string; amostra: string | null }[]) if (!contaNasVendas(p.amostra)) amostras.add(p.id);
  }
  for (const p of pedidos) {
    if (amostras.has(p.id)) continue; // pedido de amostra não converte o lead
    const atual = porLead.get(p.lead_id);
    if (!atual || Date.parse(p.primeira_confirmacao!) < Date.parse(atual)) porLead.set(p.lead_id, p.primeira_confirmacao!);
  }
  return porLead;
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
    // Gestão: o pedido confirmado no Tira-pedido também converte o lead no gráfico Evolução de clientes,
    // mesmo sem a etapa "Pedido fechado" no CRM. Se a leitura falhar, fica só o fechamento do CRM.
    let pedidosConfirmados: Map<string, string> | undefined;
    if (acesso.papel === 'administrador' || acesso.papel === 'gestor') {
      try { pedidosConfirmados = await primeirasConfirmacoes(context.supabase, acesso.empresaId, de, ate); } catch { /* sem pedidos */ }
    }
    const painel = calcularDashboard(data, leads, metricas, pedidosConfirmados);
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
