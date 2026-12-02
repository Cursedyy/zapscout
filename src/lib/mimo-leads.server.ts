import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { LeadMimoInput } from '@/lib/mimo-leads';
import { podeEditarLead } from '@/lib/mimo-leads';
import type { PapelMimo } from '@/lib/mimo-acesso';
import { codigosDb, faltaMigracaoCodigos } from '@/lib/mimo-campanhas-codigos-db';

export async function exigirMimo(db: SupabaseClient<Database>, userId: string) {
  const { data: empresa, error } = await db.from('empresas').select('id,ativa').eq('slug','mimo').maybeSingle();
  if (error || !empresa?.ativa) throw new Error('Acesso negado.');
  const { data: membro } = await db.from('empresa_membros').select('papel,ativo').eq('empresa_id',empresa.id).eq('user_id',userId).maybeSingle();
  if (!membro?.ativo) throw new Error('Acesso negado.');
  return { empresaId: empresa.id, papel: membro.papel as PapelMimo, usuarioId: userId };
}
// Atalho do pop-up: muda só a qualificação e deixa o histórico para o trigger de auditoria.
export async function atualizarQualificacaoLead(
  db: SupabaseClient<Database>,
  userId: string,
  entrada: { id: string; qualificacao: 'qualificado' | 'nao_qualificado' },
) {
  const acesso = await exigirMimo(db,userId);
  const { data: atual } = await db.from('mimo_leads').select('responsavel_id').eq('empresa_id',acesso.empresaId).eq('id',entrada.id).maybeSingle();
  if (!atual || !podeEditarLead(acesso.papel,userId,atual.responsavel_id)) throw new Error('Acesso negado.');
  const { error } = await db.from('mimo_leads').update({ qualificacao: entrada.qualificacao }).eq('empresa_id',acesso.empresaId).eq('id',entrada.id);
  if (error) throw new Error('Não foi possível qualificar o lead.');
  return { ok: true };
}
export async function salvarLeadMimo(db: SupabaseClient<Database>, userId: string, input: LeadMimoInput) {
  const acesso = await exigirMimo(db,userId);
  const { id, updated_at, ...campos } = input;
  if (!podeEditarLead(acesso.papel,userId,campos.responsavel_id)) throw new Error('Este cargo não edita leads comerciais.');
  if (!id && acesso.papel==='vendedor' && campos.responsavel_id!==userId) throw new Error('Novo lead deve ter você como responsável.');
  if (!id && acesso.papel==='vendedor' && campos.prioridade_revisada) throw new Error('Só administrador ou gestor revisa a prioridade.');
  if (id) {
    const { data: atual } = await db.from('mimo_leads').select('responsavel_id,prioridade_revisada').eq('empresa_id',acesso.empresaId).eq('id',id).maybeSingle();
    if (!atual || !podeEditarLead(acesso.papel,userId,atual.responsavel_id)) throw new Error('Acesso negado.');
    if (acesso.papel==='vendedor' && campos.responsavel_id!==atual.responsavel_id) throw new Error('Só a gestão reatribui o responsável do lead.');
    if (!updated_at) throw new Error('Reabra o lead antes de salvar.');
    if (acesso.papel==='vendedor' && campos.prioridade_revisada!==(atual.prioridade_revisada??null)) throw new Error('Só administrador ou gestor revisa a prioridade.');
  }
  // codigosDb só amplia os tipos com campanha_codigo_id (migração preparada); sem o campo nada muda.
  const leads = codigosDb(db).from('mimo_leads');
  if (campos.campanha_codigo_id === undefined) delete campos.campanha_codigo_id;
  // Estado/ramo só existem após a migração 0071; omitidos, o banco antigo segue aceitando o salvamento.
  if (campos.estado === undefined) delete campos.estado;
  if (campos.ramo === undefined) delete campos.ramo;
  if (!id) {
    // Cadastro sem RETURNING: a política de leitura (pode_ver_mimo_lead, migração 0041) procura o lead pelo id,
    // e o Postgres avalia essa política antes de a linha existir; com .select() todo cadastro falhava por RLS.
    const novoId = crypto.randomUUID();
    const { error } = await leads.insert({ ...campos,id:novoId,empresa_id:acesso.empresaId,created_by:userId });
    if (error) throw erroGravarLead(error);
    return { id: novoId };
  }
  const { data, error } = await leads.update(campos).eq('empresa_id',acesso.empresaId).eq('id',id).eq('updated_at',updated_at ?? '').select('id').maybeSingle();
  if (error) throw erroGravarLead(error);
  if (!data) throw new Error('O lead mudou durante a edição. Reabra antes de salvar.');
  return data;
}

function erroGravarLead(error: { code?: string; message?: string }) {
  if (error.code === '23505') return new Error('Já existe um lead com este telefone. Edite o cadastro existente para preservar o histórico.');
  const mensagem=String(error.message??'').toLocaleLowerCase('pt-BR');
  if (mensagem.includes('responsável inválido')) return new Error('O responsável selecionado não pode receber leads. Escolha um administrador, gestor ou vendedor ativo.');
  if (mensagem.includes('data de entrada inválida')) return new Error('A data de entrada não pode estar no futuro.');
  if (mensagem.includes('data de conversão inválida')) return new Error('A data de conversão deve ser igual ou posterior à entrada e não pode estar no futuro.');
  if (mensagem.includes('informe o valor e a data do pedido fechado')) return new Error('Para fechar o lead, informe o valor e a data da conversão.');
  if (mensagem.includes('só administrador ou gestor revisa a prioridade')) return new Error('Só administrador ou gestor pode alterar a prioridade revisada.');
  if (mensagem.includes('não é permitido reatribuir este lead')) return new Error('Seu cargo não pode alterar o responsável deste lead.');
  if (mensagem.includes('código de campanha arquivado') || mensagem.includes('mimo_leads_campanha_codigo_fk')) return new Error('Escolha um código de campanha ativo desta empresa.');
  if (faltaMigracaoCodigos(error)) return new Error('O código de campanha ainda não foi ativado no banco. Salve sem código.');
  return new Error('Não foi possível salvar o lead. Confira os campos e tente novamente.');
}