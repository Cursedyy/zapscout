import { z } from 'zod';
import { limitesMes } from './mimo-periodo';
import { calcularVendasMensais } from './mimo-vendas-mensais';

// Pure, client-safe calculation of the MiMo commercial dashboard.
// Cohort rule: every metric uses only the leads that ENTERED in the period, and only
// Meta rows fully contained in the same period, so numerators and denominators never mix periods.

export const filtroDashboardSchema = z.object({
  inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  campanha: z.string().trim().max(200).default(''),
  origem: z.enum(['', 'meta_ads', 'whatsapp', 'indicacao', 'organico', 'outra']).default(''),
}).refine(v => v.inicio <= v.fim, 'Período inválido.')
  .refine(v => (Date.parse(v.fim) - Date.parse(v.inicio)) / 86400000 <= 366, 'Escolha no máximo 1 ano.');
export type FiltroDashboard = z.infer<typeof filtroDashboardSchema>;

export type LeadDash = { id?: string; entrada_em: string; perfil: string; origem: string; campanha_origem: string; qualificacao: string; etapa: string; conversao_em: string | null; valor_pedido: number | null; atendimento_em?: string | null; qualificacao_em?: string | null };
export type MetricaDash = { data_inicio: string; data_fim: string; campanha: string; investimento: number | null; leads_meta: number | null };

const TZ = '-03:00'; // America/Sao_Paulo (sem horário de verão desde 2019)
export const limitesPeriodo = (f: { inicio: string; fim: string }) => ({ de: `${f.inicio}T00:00:00${TZ}`, ate: `${f.fim}T23:59:59.999${TZ}` });
export const diaLocal = (iso: string) => new Date(Date.parse(iso) - 3 * 3600000).toISOString().slice(0, 10);
export type PeriodoClientes = 'dia' | 'semana' | 'mes';
type PontoClientes = { periodo: string; atendidos: number; qualificados: number; convertidos: number };

export function agruparClientes(dias: PontoClientes[], periodo: PeriodoClientes) {
  const grupos = new Map<string, PontoClientes>();
  for (const dia of dias) {
    let chave = dia.periodo;
    if (periodo === 'mes') chave = chave.slice(0, 7);
    if (periodo === 'semana') {
      const segunda = new Date(chave + 'T00:00:00Z');
      segunda.setUTCDate(segunda.getUTCDate() - (segunda.getUTCDay() + 6) % 7);
      chave = segunda.toISOString().slice(0, 10);
    }
    const grupo = grupos.get(chave) ?? { periodo: chave, atendidos: 0, qualificados: 0, convertidos: 0 };
    grupo.atendidos += dia.atendidos;
    grupo.qualificados += dia.qualificados;
    grupo.convertidos += dia.convertidos;
    grupos.set(chave, grupo);
  }
  return [...grupos.values()];
}
export const razao = (n: number | null, d: number) => (n === null || d === 0 ? null : n / d);
const arred = (v: number) => Math.round(v * 100) / 100;

// Shared cohort filters, also used by the weekly report and CSV exports so they never diverge.
export function filtrarLeadsPeriodo<T extends Pick<LeadDash, 'entrada_em' | 'origem' | 'campanha_origem'>>(f: FiltroDashboard, leads: T[]) {
  const { de, ate } = limitesPeriodo(f);
  const campanha = f.campanha.trim().toLowerCase();
  return leads.filter(l => {
    const t = Date.parse(l.entrada_em);
    return t >= Date.parse(de) && t <= Date.parse(ate)
      && (!f.origem || l.origem === f.origem)
      && (!campanha || l.campanha_origem.trim().toLowerCase() === campanha);
  });
}
export function filtrarMetricasPeriodo<T extends Pick<MetricaDash, 'data_inicio' | 'data_fim' | 'campanha'>>(f: FiltroDashboard, metricas: T[]) {
  const campanha = f.campanha.trim().toLowerCase();
  return metricas.filter(m => m.data_inicio >= f.inicio && m.data_fim <= f.fim && (!campanha || m.campanha.trim().toLowerCase() === campanha));
}
export const ehPedidoFechado = (f: FiltroDashboard, l: Pick<LeadDash, 'etapa' | 'valor_pedido' | 'conversao_em'>) =>
  l.etapa === 'pedido_fechado' && l.valor_pedido !== null && !!l.conversao_em && Date.parse(l.conversao_em) <= Date.parse(limitesPeriodo(f).ate);

/**
 * Definição única de convertido (decisão do usuário, 14/12/2026): pedido confirmado no Tira-pedido, sem amostra.
 * Troca o fechamento manual do CRM pela primeira confirmação do lead (valor em reais); lead sem pedido
 * confirmado deixa de contar como convertido, mesmo marcado "Pedido fechado" no CRM.
 */
export function comConversoes<T extends Pick<LeadDash, 'id' | 'etapa' | 'conversao_em' | 'valor_pedido'>>(leads: T[], conversoes: ReadonlyMap<string, { em: string; valor: number }>): T[] {
  return leads.map(l => {
    const c = l.id ? conversoes.get(l.id) : undefined;
    return c ? { ...l, etapa: 'pedido_fechado', conversao_em: c.em, valor_pedido: c.valor } : { ...l, conversao_em: null, valor_pedido: null };
  });
}

export function calcularDashboard(f: FiltroDashboard, leadsBrutos: LeadDash[], metricasBrutas: MetricaDash[]) {
  const leads = filtrarLeadsPeriodo(f, leadsBrutos);
  const dentro = filtrarMetricasPeriodo(f, metricasBrutas);
  const parciais = metricasBrutas.filter(m => m.data_inicio <= f.fim && m.data_fim >= f.inicio && !(m.data_inicio >= f.inicio && m.data_fim <= f.fim)).length;
  // Investment only makes sense when the lead universe can contain Meta leads.
  const investimentoAplicavel = !f.origem || f.origem === 'meta_ads';
  const comInvest = dentro.filter(m => m.investimento !== null);
  const investimento = investimentoAplicavel && comInvest.length ? arred(comInvest.reduce((s, m) => s + (m.investimento ?? 0), 0)) : null;
  const comLeadsMeta = dentro.filter(m => m.leads_meta !== null);
  const leadsMeta = comLeadsMeta.length ? comLeadsMeta.reduce((s, m) => s + (m.leads_meta ?? 0), 0) : null;

  const gerados = leads.length;
  const qualificados = leads.filter(l => l.qualificacao === 'qualificado').length;
  const clientes = leads.filter(l => ehPedidoFechado(f, l));
  const novosClientes = clientes.length;
  const evolucao = new Map<string, PontoClientes>();
  for (let dia = f.inicio; dia <= f.fim; dia = new Date(Date.parse(dia) + 86400000).toISOString().slice(0, 10)) {
    evolucao.set(dia, { periodo: dia, atendidos: 0, qualificados: 0, convertidos: 0 });
  }
  const contar = (data: string | null | undefined, campo: Exclude<keyof PontoClientes, 'periodo'>) => {
    const ponto = data && evolucao.get(diaLocal(data));
    if (ponto) ponto[campo]++;
  };
  for (const lead of leads) {
    contar(lead.atendimento_em, 'atendidos');
    contar(lead.qualificacao_em, 'qualificados');
  }
  for (const lead of clientes) contar(lead.conversao_em, 'convertidos');
  const receita = arred(clientes.reduce((s, l) => s + (l.valor_pedido ?? 0), 0));

  const porPerfil: Record<string, number> = {};
  for (const l of leads) porPerfil[l.perfil] = (porPerfil[l.perfil] ?? 0) + 1;

  const mensal = (Date.parse(f.fim) - Date.parse(f.inicio)) / 86400000 > 62;
  const chave = (d: string) => (mensal ? d.slice(0, 7) : d);
  const serie = new Map<string, { periodo: string; investimento: number; leads: number; pedidos: number }>();
  const ponto = (k: string) => serie.get(k) ?? serie.set(k, { periodo: k, investimento: 0, leads: 0, pedidos: 0 }).get(k)!;
  for (let d = f.inicio; d <= f.fim; d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10)) ponto(chave(d));
  if (investimentoAplicavel) for (const m of comInvest) ponto(chave(m.data_inicio)).investimento = arred(ponto(chave(m.data_inicio)).investimento + (m.investimento ?? 0));
  for (const l of leads) ponto(chave(diaLocal(l.entrada_em))).leads++;
  for (const l of clientes) ponto(chave(diaLocal(l.conversao_em!))).pedidos++;

  const nomes = new Set<string>();
  dentro.forEach(m => m.campanha && nomes.add(m.campanha.trim()));
  leads.forEach(l => l.campanha_origem.trim() && nomes.add(l.campanha_origem.trim()));
  const porCampanha = [...nomes].sort().map(nome => {
    const k = nome.toLowerCase();
    const ls = leads.filter(l => l.campanha_origem.trim().toLowerCase() === k);
    const ms = dentro.filter(m => m.campanha.trim().toLowerCase() === k && m.investimento !== null);
    const inv = investimentoAplicavel && ms.length ? arred(ms.reduce((s, m) => s + (m.investimento ?? 0), 0)) : null;
    const q = ls.filter(l => l.qualificacao === 'qualificado').length;
    const c = clientes.filter(l => l.campanha_origem.trim().toLowerCase() === k).length;
    return { campanha: nome, investimento: inv, leads: ls.length, qualificados: q, clientes: c, cpl: razao(inv, ls.length), cacMidia: razao(inv, c) };
  });

  return {
    filtro: f,
    evolucaoClientes: [...evolucao.values()],
    indicadores: {
      investimento, leadsGerados: gerados, qualificados, novosClientes, receita,
      cpl: razao(investimento, gerados),
      taxaQualificacao: gerados ? (qualificados / gerados) * 100 : null,
      cpql: razao(investimento, qualificados),
      taxaConversao: gerados ? (novosClientes / gerados) * 100 : null,
      cacMidia: razao(investimento, novosClientes),
    },
    leadsPorPerfil: Object.entries(porPerfil).map(([perfil, total]) => ({ perfil, total })).sort((a, b) => b.total - a.total),
    serie: [...serie.values()].sort((a, b) => a.periodo.localeCompare(b.periodo)),
    granularidade: mensal ? 'mes' as const : 'dia' as const,
    porCampanha,
    avisos: {
      leadsMeta, // informativo; nunca somado aos leads do CRM
      metaParciais: parciais,
      investimentoAplicavel,
      semMeta: dentro.length === 0,
      leadsMetaSemCampanha: leads.filter(l => l.origem === 'meta_ads' && !l.campanha_origem.trim()).length,
      clientesSemCampanha: clientes.filter(l => !l.campanha_origem.trim()).length,
    },
  };
}
export type Dashboard = ReturnType<typeof calcularDashboard>;

/**
 * Miniatura de cada mês fechado: indicadores do dashboard daquele mês (mesma coorte) e,
 * para a gestão, meta e realizado das vendas diárias. Mês sem vendas registradas fica
 * com `vendas: null`, nunca com zero presumido.
 */
export function resumirMeses(competencias: string[], leads: LeadDash[], metricas: MetricaDash[], vendasBrutas: unknown[], pedidosPorData: Record<string, number> = {}) {
  const vendas = new Map<string, ReturnType<typeof calcularVendasMensais>['total']>();
  for (const bruto of vendasBrutas) {
    try { const v = calcularVendasMensais(bruto, pedidosPorData); vendas.set(v.competencia, v.total); } catch { /* registro inválido fica de fora */ }
  }
  return competencias.map((competencia) => {
    const filtro = filtroDashboardSchema.parse(limitesMes(competencia));
    const i = calcularDashboard(filtro, leads, metricas).indicadores;
    return {
      competencia,
      leads: i.leadsGerados, qualificados: i.qualificados, clientes: i.novosClientes, receita: i.receita,
      taxaConversao: i.taxaConversao, investimento: i.investimento, cacMidia: i.cacMidia,
      vendas: vendas.get(competencia) ?? null,
    };
  });
}
export type ResumoMes = ReturnType<typeof resumirMeses>[number];
