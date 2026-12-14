import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { hashTokenMimo,mensagemMimo,numeroConectadoMimo,conteudoRecebidoMimo,referenciaAnuncioMimo,idEnvioMimo,ecoOpcoesExtrasAgenteMimo } from './mimo-whatsapp';
import { uazStatus, type UazStatus } from './uazapi.server';
import { pedidoSaidaProspeccao } from './mimo-prospeccao';
import { mesmoTelefoneBr } from './mimo-aquecimento';
const consultasEmAndamento = new Map<string, Promise<UazStatus>>();
async function numeroAoVivo(hash: string, token: string) {
 let consulta = consultasEmAndamento.get(hash);
 if (!consulta) { consulta = uazStatus(token, AbortSignal.timeout(7000)); consultasEmAndamento.set(hash, consulta); }
 try { return await consulta; } finally { if (consultasEmAndamento.get(hash) === consulta) consultasEmAndamento.delete(hash); }
}

export async function receberWhatsappMimo(db:SupabaseClient<Database>,ownerId:string,token:string,item:unknown,texto:string) {
 const hash=await hashTokenMimo(token);
 const {data:v,error} = await db.from('mimo_whatsapp_vinculos').select('id,empresa_id,instancia_id,owner_id,numero_comercial,finalidade').eq('token_sha256',hash).eq('owner_id',ownerId).eq('ativo',true).maybeSingle();
 if(error)throw new Error('mimo_vinculo_consulta');
 if(!v)return false;
 // Fail closed when the current credential is duplicated across owners or no longer belongs to the confirmed instance.
 const [{data:profiles,error:pe},{data:instancias,error:ie}] = await Promise.all([
  db.from('profiles').select('id').eq('uazapi_instance_token',token),
  db.from('uazapi_instancias').select('id,user_id').eq('token',token),
 ]);
 if(pe||ie)throw new Error('mimo_identidade_consulta');
 const proprietarios=new Set([...(profiles??[]).map(p=>p.id),...(instancias??[]).map(i=>i.user_id)]);
 if(proprietarios.size!==1||!proprietarios.has(ownerId)||(v.instancia_id!==null&&!instancias?.some(i=>i.id===v.instancia_id&&i.user_id===ownerId))||(v.instancia_id===null&&!profiles?.some(p=>p.id===ownerId))){
  await db.from('mimo_whatsapp_diagnosticos').insert({empresa_id:v.empresa_id,vinculo_id:v.id,codigo:'identidade_divergente'});return true;
 }
 // Echo of the agent's own extra-options message: handled, never a manual takeover.
 if(ecoOpcoesExtrasAgenteMimo(item,texto))return true;
 const mensagem=mensagemMimo(item,conteudoRecebidoMimo(item,texto));
 if(!mensagem){await db.from('mimo_whatsapp_diagnosticos').insert({empresa_id:v.empresa_id,vinculo_id:v.id,codigo:'evento_ignorado_invalido_ou_sem_id'});return true;}
 // Conversa entre dois chips de disparo da MiMo (aquecimento): nunca vira lead nem conversa no painel.
 if(await conversaEntreChips(db,v,mensagem.telefone))return true;
 let atual: UazStatus;
 try { atual=await numeroAoVivo(hash,token); } catch { throw new Error('mimo_numero_live_indisponivel'); }
 const aoVivo=numeroConectadoMimo(atual.profileNumber);
 if(atual.status!=='connected'||!aoVivo)throw new Error('mimo_numero_live_pendente');
 // Com ou sem o nono dígito é o mesmo chip; só outro número é divergente.
 if(!mesmoTelefoneBr(aoVivo,numeroConectadoMimo(v.numero_comercial)??'')){await db.from('mimo_whatsapp_diagnosticos').insert({empresa_id:v.empresa_id,vinculo_id:v.id,codigo:'numero_comercial_divergente'});return true;}
 const args={_vinculo:v.id,_owner:ownerId,_token_sha256:hash,_message_id:mensagem.fromMe?idEnvioMimo(mensagem.messageId,aoVivo):mensagem.messageId,_telefone:mensagem.telefone,_nome:mensagem.nome,_texto:mensagem.texto,_contato_em:mensagem.contatoEm,_from_me:mensagem.fromMe};
 const referencia=referenciaAnuncioMimo(item);
 let resultado=referencia?await db.rpc('mimo_receber_whatsapp',{...args,...{_referencia:referencia}}):await db.rpc('mimo_receber_whatsapp',args);
 // Compatibility until the prepared SQL is applied; a missing signature executed no write.
 if(referencia&&['PGRST202','42883'].includes(resultado.error?.code??''))resultado=await db.rpc('mimo_receber_whatsapp',args);
 const erro=resultado.error;
 if(erro){
  const {error:logError}=await db.from('mimo_whatsapp_diagnosticos').insert({empresa_id:v.empresa_id,vinculo_id:v.id,message_id:mensagem.messageId,codigo:'recebimento_falhou'});
  if(logError)console.error('[mimo-whatsapp] diagnostico_indisponivel');
  throw new Error('mimo_recebimento_falhou');
 }
 if(!mensagem.fromMe&&pedidoSaidaProspeccao(mensagem.texto))await registrarSaidaProspeccao(db,v.id,mensagem);
 // Chip de disparo: resposta da loja vai para o agente das redes; mensagem que saiu do chip e não
 // foi o agente marca que a equipe assumiu. Falha aqui não perde a mensagem (já registrada acima).
 else if(v.instancia_id&&v.finalidade==='entrada')await agenteRedes(db,v.id,mensagem);
 return true;
}

async function agenteRedes(db:SupabaseClient<Database>,vinculo:string,m:{telefone:string;messageId:string;texto:string;fromMe:boolean}) {
 const r=await (db as unknown as SupabaseClient<Database&{public:{Functions:{mimo_redes_receber:{Args:{_vinculo:string;_telefone:string;_message_id:string;_texto:string};Returns:unknown};mimo_redes_eco:{Args:{_vinculo:string;_telefone:string;_message_id:string;_texto:string};Returns:unknown}}}}>)
  .rpc(m.fromMe?'mimo_redes_eco':'mimo_redes_receber',{_vinculo:vinculo,_telefone:m.telefone,_message_id:m.messageId,_texto:m.texto.slice(0,4000)});
 // Migração 0094 ainda não aplicada: nada a fazer.
 if(r.error&&!['PGRST202','42883'].includes(r.error.code??''))console.error('[mimo-whatsapp] agente_redes_falhou');
}

/** O número recebedor e o outro lado são chips de disparo ativos da mesma empresa. */
async function conversaEntreChips(db:SupabaseClient<Database>,v:{id:string;empresa_id:string;instancia_id:string|null;finalidade?:string|null},telefone:string){
 if(!v.instancia_id||v.finalidade!=='entrada')return false;
 const {data,error}=await db.from('mimo_whatsapp_vinculos').select('id,numero_comercial').eq('empresa_id',v.empresa_id).eq('ativo',true).eq('finalidade','entrada').not('instancia_id','is',null);
 if(error)throw new Error('mimo_chips_consulta');
 return (data??[]).some(o=>o.id!==v.id&&mesmoTelefoneBr(o.numero_comercial,telefone));
}

/**
 * Resposta "SAIR" à prospecção em massa: o telefone nunca mais recebe prospecção (o banco confere
 * antes de cada envio). Uma falha faz o webhook repetir; o recebimento acima não duplica a mensagem.
 */
async function registrarSaidaProspeccao(db:SupabaseClient<Database>,vinculo:string,m:{telefone:string;messageId:string;texto:string}) {
 const r=await (db as unknown as SupabaseClient<Database&{public:{Functions:{mimo_prospeccao_registrar_saida:{Args:{_vinculo:string;_telefone:string;_message_id:string;_texto:string};Returns:unknown}}}}>)
  .rpc('mimo_prospeccao_registrar_saida',{_vinculo:vinculo,_telefone:m.telefone,_message_id:m.messageId,_texto:m.texto.slice(0,500)});
 // Migração 0091 ainda não aplicada: nada a registrar.
 if(r.error&&['PGRST202','42883','42P01'].includes(r.error.code??''))return;
 if(r.error)throw new Error('mimo_prospeccao_saida_falhou');
}
