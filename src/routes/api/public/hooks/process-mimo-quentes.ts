import {createFileRoute} from '@tanstack/react-router';
import {gateCronHook} from '@/lib/hook-gate.server';
export const Route=createFileRoute('/api/public/hooks/process-mimo-quentes')({server:{handlers:{POST:async({request})=>{
 const gate=await gateCronHook(request,'process-mimo-quentes');if(gate)return gate;
 try {
  const {agendarFollowupMimo, agendarFollowupsPainelMimo}=await import('@/lib/mimo-agente-followup.server');
  const {executarObservacaoMimo}=await import('@/lib/mimo-agente-quentes-worker.server');
  const {sincronizarReacoesMimo}=await import('@/lib/mimo-agente-reacoes.server');
  const {processarConversoesMetaMimo}=await import('@/lib/mimo-meta-conversoes.server');
  const {avisarSemRespostaMimo}=await import('@/lib/mimo-agente-sem-resposta.server');
  await agendarFollowupMimo();
  const followups = await agendarFollowupsPainelMimo().catch(() => 'indisponivel');
  const lerReacoes = sincronizarReacoesMimo().catch(() => 'indisponivel');
  const [resultado, reacoes, conversoesMeta, semResposta] = await Promise.all([
   executarObservacaoMimo(),
   lerReacoes,
   // Funil (lead qualificado, pedido, faturamento) para o Meta aprender; uma falha nunca derruba o job.
   processarConversoesMetaMimo().catch(() => ({situacao:'indisponivel'})),
   // Lead qualificado sem resposta humana em 1 hora útil: segundo aviso no grupo, uma vez por lead.
   // Depois das reações: sem lê-las, um lead já atendido receberia o aviso (a folga de 3 h cobre a próxima rodada).
   lerReacoes.then(async (r) => r === 'indisponivel' ? 'aguardando_reacoes' : await avisarSemRespostaMimo()).catch(() => 'indisponivel'),
  ]);
  return Response.json({resultado, followups, reacoes, conversoesMeta, semResposta, release:'mimo-followups-painel-1'},{headers:{'Cache-Control':'no-store'}});
 }
 catch{return Response.json({erro:'observacao_processamento_indisponivel'},{status:503,headers:{'Cache-Control':'no-store'}});}
}}}});
