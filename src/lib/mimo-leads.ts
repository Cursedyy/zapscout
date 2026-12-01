import { z } from 'zod';
import type { Database } from '@/integrations/supabase/types';
import type { PapelMimo } from '@/lib/mimo-acesso';
import { CODIGOS_MOTIVO } from '@/lib/mimo-qualidade';

export const PERFIS = { emporio: 'Empório', supermercado: 'Supermercado', farmacia: 'Farmácia', distribuidor: 'Distribuidor', representante: 'Representante', outro: 'Outro' };
export const ORIGENS = { meta_ads: 'Meta Ads', whatsapp: 'WhatsApp', indicacao: 'Indicação', organico: 'Orgânico', outra: 'Outra' };
export const ETAPAS = { novo: 'Novo', contato_realizado: 'Contato realizado', em_negociacao: 'Em negociação', pedido_fechado: 'Pedido fechado', perdido: 'Perdido' };
export const QUALIFICACOES = { pendente: 'Pendente', qualificado: 'Qualificado', nao_qualificado: 'Não qualificado' };
export type MimoLead = Database['public']['Tables']['mimo_leads']['Row'];
export type MimoHistorico = Database['public']['Tables']['mimo_lead_historico']['Row'];
export function normalizarTelefoneMimo(valor: string) {
  let n = valor.replace(/\D/g, '');
  if (!n) return null;
  if (n.startsWith('00')) n = n.slice(2);
  if ([10, 11].includes(n.length)) n = `55${n}`;
  if (n.length < 12 || n.length > 15 || /^(\d)\1+$/.test(n)) throw new Error('Telefone inválido.');
  return n;
}
// O banco devolve datas com fuso ("+00:00") e microssegundos; o editor reenvia esses valores sem
// conversão, então eles precisam ser aceitos como vieram (updated_at também serve à checagem de versão).
const dataHoraMimo = z.string().datetime({ offset: true });
export const leadMimoSchema = z.object({
  id: z.string().uuid().optional(), updated_at: dataHoraMimo.optional(),
  nome_empresa: z.string().trim().min(2).max(200), nome_contato: z.string().trim().max(200),
  telefone: z.string().max(40).refine(v => { try { normalizarTelefoneMimo(v); return true; } catch { return false; } }, 'Telefone inválido.'),
  perfil: z.enum(['emporio','supermercado','farmacia','distribuidor','representante','outro']),
  origem: z.enum(['meta_ads','whatsapp','indicacao','organico','outra']),
  campanha_origem: z.string().trim().max(200), anuncio_origem: z.string().trim().max(200),
  entrada_em: dataHoraMimo, etapa: z.enum(['novo','contato_realizado','em_negociacao','pedido_fechado','perdido']),
  qualificacao: z.enum(['pendente','qualificado','nao_qualificado']), responsavel_id: z.string().uuid().nullable(),
  valor_pedido: z.number().min(0).max(999999999999.99).nullable(), conversao_em: dataHoraMimo.nullable(),
  motivo_perda: z.string().trim().max(2000), observacoes: z.string().max(10000),
  email: z.string().trim().max(254).refine(v => !v || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'E-mail inválido.').default(''),
  motivo_perda_codigo: z.enum(CODIGOS_MOTIVO).nullable().default(null),
  orcamento_estimado: z.number().min(0).max(999999999999.99).nullable().default(null),
  prioridade_revisada: z.enum(['alta','media','baixa']).nullable().default(null),
  // Código de campanha (centro de custo). Omitido = não alterar; o banco valida empresa e código ativo.
  campanha_codigo_id: z.string().uuid().nullable().optional(),
  // Estado e ramo (migração 0071). Omitidos = não alterar; o agente preenche quando a equipe não digitou.
  estado: z.string().trim().max(100).optional(),
  ramo: z.string().trim().max(200).optional(),
}).superRefine((v, ctx) => {
  const erro = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  if (v.etapa === 'pedido_fechado' && (v.valor_pedido === null || !v.conversao_em)) erro('valor_pedido', 'Informe valor e data do pedido.');
  if (v.etapa === 'perdido' && !v.motivo_perda_codigo) erro('motivo_perda_codigo', 'Escolha o motivo da perda.');
  // Compara instantes: com fusos ou precisões diferentes, a ordem do texto não é a ordem do tempo.
  if (v.conversao_em && Date.parse(v.conversao_em) < Date.parse(v.entrada_em)) erro('conversao_em', 'A conversão não pode preceder a entrada.');
  if (Date.parse(v.entrada_em) > Date.now() + 300000 || (v.conversao_em && Date.parse(v.conversao_em) > Date.now() + 300000)) erro('entrada_em', 'Não use datas futuras.');
});
export type LeadMimoInput = z.infer<typeof leadMimoSchema>;
export function podeEditarLead(papel: PapelMimo, _usuario: string, _responsavel: string | null) {
  return ['administrador','gestor','vendedor'].includes(papel);
}