import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database,Json} from '@/integrations/supabase/types';
import {comercialV2} from './mimo-comercial-v2-db';
import {exigirMimo} from './mimo-leads.server';
import {acessoConexaoMimo,desafioNumeroMimo,verificarDesafioNumeroMimo,numeroConectado,qrSeguroMimo} from './mimo-whatsapp-conexao.server';
import {hashTokenMimo} from './mimo-whatsapp';
import {uazStatus,uazConnect,uazInitInstance,uazListarInstancias,uazUpdateWebhook,UazApiError} from './uazapi.server';
import {ESPACOS_DISPARO} from './mimo-numeros-disparo';
import {publicWebhookUrl} from './whatsapp.functions';
import {schemaAusente} from './mimo-comercial';
import {COMERCIAL_PENDENTE,identidadeAuxiliar,type AuxiliarInput,type ConfirmarAuxiliar} from './mimo-comercial-v2';
type Context={supabase:SupabaseClient<Database>;userId:string};
export async function capacidadeComercial(db:SupabaseClient<Database>,empresa:string){
 const r=await comercialV2(db).rpc('mimo_comercial_capacidade',{_empresa:empresa});
 if(schemaAusente(r.error))return false;
 if(r.error)throw Error('Não foi possível verificar a preparação comercial. Tente novamente.');
 return r.data===2;
}
async function recursos(c:Context){
 const a=await acessoConexaoMimo(c);
 if(!await capacidadeComercial(c.supabase,a.empresaId))throw Error(COMERCIAL_PENDENTE);
 const {supabaseAdmin:db}=await import('@/integrations/supabase/client.server');return {a,db};
}
async function selecionada(db:SupabaseClient<Database>,owner:string,id:string|null){
 if(id===null){
  const p=await db.from('profiles').select('uazapi_instance_token,wa_provider,wa_method').eq('id',owner).single();
  if(p.error||!p.data?.uazapi_instance_token||!['uazapi',null].includes(p.data.wa_provider)||!['qrcode',null].includes(p.data.wa_method))throw Error('Conexão principal indisponível.');
  const token=p.data.uazapi_instance_token;
  const [ps,is]=await Promise.all([db.from('profiles').select('id').eq('uazapi_instance_token',token),db.from('uazapi_instancias').select('id').eq('token',token)]);
  if(ps.error||is.error||ps.data?.length!==1||ps.data[0].id!==owner||is.data?.length)throw Error('Identidade principal ambígua.');
  return {token,id:null};
 }
 const r=await db.from('uazapi_instancias').select('id,user_id,token,status').eq('id',id).eq('user_id',owner).maybeSingle();
 if(r.error||!r.data?.token)throw Error('Instância auxiliar indisponível. A conexão principal não foi alterada.');
 const token=r.data.token;
 const [p,i]=await Promise.all([db.from('profiles').select('id').eq('uazapi_instance_token',token),db.from('uazapi_instancias').select('id,user_id').eq('token',token)]);
 if(p.error||i.error||!identidadeAuxiliar(p.data??[],i.data??[],owner,id))throw Error('Identidade da instância ambígua. Nenhuma conexão foi alterada.');
 return {token,id};
}
/** Purpose and instance selector are part of the signed credential context. */
export const contextoDesafioAuxiliar=(hash:string,id:string|null,finalidade:string)=>JSON.stringify({hash,id,finalidade,uso:'auxiliar-v2'});
export async function painelComercialV2(c:Context){
 const a=await acessoConexaoMimo(c);
 if(!await capacidadeComercial(c.supabase,a.empresaId))return {disponivel:false as const,motivo:COMERCIAL_PENDENTE};
 const {supabaseAdmin:db}=await import('@/integrations/supabase/client.server');
 const [i,v,config,m]=await Promise.all([
 db.from('uazapi_instancias').select('id,nome,tipo,status').eq('user_id',c.userId).order('created_at'),
 comercialV2(db).from('mimo_whatsapp_vinculos').select('id,instancia_id,numero_comercial,finalidade,ativo,confirmado_em').eq('empresa_id',a.empresaId).eq('owner_id',c.userId),
 comercialV2(c.supabase).from('mimo_follow_aviso_config').select('membro_id,vinculo_id,numero,versao,confirmado_em,ativo,inicio_em').eq('empresa_id',a.empresaId),
 comercialV2(c.supabase).rpc('mimo_comercial_responsaveis',{_empresa:a.empresaId})]);
 if(i.error||v.error||config.error||m.error)throw Error('Não foi possível carregar a configuração comercial.');
 return {disponivel:true as const,instancias:i.data??[],vinculos:v.data??[],avisos:config.data??[],membros:m.data??[],workerAtivo:process.env.MIMO_FOLLOW_AVISOS_WORKER==='ativo'};
}
export async function estadoAuxiliar(c:Context,input:AuxiliarInput){
 const {a,db}=await recursos(c);const i=await selecionada(db,c.userId,input.id);
 const s=await uazStatus(i.token,AbortSignal.timeout(7000));
 const numero=s.status==='connected'?numeroConectado(s.profileNumber):null;
 const hash=await hashTokenMimo(i.token);const chave=contextoDesafioAuxiliar(hash,i.id,input.finalidade);
 return {status:s.status,numero,qrcode:s.status==='connected'?null:qrSeguroMimo(s.qrcode),desafio:numero?desafioNumeroMimo(a.empresaId,c.userId,chave,numero):null};
}
export async function parearAuxiliar(c:Context,input:AuxiliarInput){
 if(input.id===null)throw Error('Pareamento adicional não altera a conexão principal.');
 const {db}=await recursos(c);const i=await selecionada(db,c.userId,input.id);
 const s=await uazStatus(i.token,AbortSignal.timeout(7000));
 if(s.status==='connected')return {status:s.status,qrcode:null};
 if(!process.env.UAZAPI_WEBHOOK_SECRET)throw Error('Recebimento autenticado não configurado.');
 await acessoConexaoMimo(c);await selecionada(db,c.userId,input.id);
 await uazUpdateWebhook(i.token,publicWebhookUrl(),['messages'],{incluirEnviosApi:true});
 const r=await uazConnect(i.token);return {status:r.status,qrcode:qrSeguroMimo(r.qrcode)};
}
export async function criarAuxiliar(c:Context,slot:string){
 const {a,db}=await recursos(c);
 if(!process.env.UAZAPI_ADMIN_TOKEN||!process.env.UAZAPI_WEBHOOK_SECRET)throw Error('Criação comercial não configurada.');
 const r=await comercialV2(db).rpc('mimo_comercial_auxiliar_reservar',{_empresa:a.empresaId,_ator:c.userId,_slot:slot});
 if(r.error||!r.data)throw Error('Não foi possível reservar instância. Confira a configuração.');
 if(!r.data.criada)throw Error('Este espaço já existe. Se a criação foi interrompida, revise com a gestão; não será repetida automaticamente.');
 // Durable reservation is marked uncertain BEFORE provider creation; never overwrite/retry tokens.
 const i=await uazInitInstance(`mimo_${r.data.id}`).catch((e:unknown)=>{
  if(e instanceof UazApiError&&e.status===429)throw Error('A UAZAPI, que conecta os WhatsApps, não deixou criar mais uma conexão: o plano chegou ao limite de conexões ou houve tentativas demais. Libere ou contrate uma conexão no painel da UAZAPI e avise a gestão antes de tentar de novo.');
  throw e;
 });
 await acessoConexaoMimo(c);
 const salvo=await db.from('uazapi_instancias').update({token:i.token,status:'disconnected'}).eq('id',r.data.id).eq('user_id',c.userId).is('token',null).select('id').maybeSingle();
 if(salvo.error||!salvo.data)throw Error('Criação pendente de revisão. Não tente recriar automaticamente.');
 return {id:salvo.data.id};
}
const LIMITE_UAZAPI='A UAZAPI, que conecta os WhatsApps, não deixou criar mais uma conexão: o plano chegou ao limite de conexões ou houve tentativas demais. Libere ou contrate uma conexão no painel da UAZAPI e avise a gestão antes de tentar de novo.';
/**
 * Recupera um espaço comercial adicional (comercial_1..100) que não funciona mais, para conectar um
 * chip nele. Nunca mexe em espaço com número ativo. Três casos:
 *  - token aceito pela UAZAPI: nada muda (renovado: false);
 *  - token recusado (401: a conexão foi apagada na UAZAPI): cria uma conexão nova no lugar;
 *  - criação interrompida (sem token): procura na UAZAPI a conexão com o nome do espaço e adota o
 *    token; só cria se ela não existir. Se a lista da UAZAPI não puder ser lida, não cria nada,
 *    para não deixar conexão órfã ocupando o plano.
 */
export async function renovarAuxiliar(c:Context,id:string){
 const {db}=await recursos(c);
 const r=await db.from('uazapi_instancias').select('id,user_id,tipo,token,status').eq('id',id).eq('user_id',c.userId).maybeSingle();
 if(r.error||!r.data||!(ESPACOS_DISPARO as readonly string[]).includes(r.data.tipo))throw Error('Espaço de conexão indisponível. Nenhuma conexão foi alterada.');
 const ativos=await comercialV2(db).from('mimo_whatsapp_vinculos').select('id').eq('instancia_id',id).eq('ativo',true);
 if(ativos.error)throw Error('Não foi possível conferir os números deste espaço. Nenhuma conexão foi alterada.');
 if((ativos.data??[]).length)throw Error('Este espaço tem um número ativo. Pause o número antes de usar o espaço para outro chip.');
 const antigo=r.data.token;
 if(antigo){
  try{await uazStatus(antigo,AbortSignal.timeout(7000));return {id,renovado:false};}
  catch(e){if(!(e instanceof UazApiError&&e.status===401))throw e;}
 }
 const nome=`mimo_${id}`;
 let token:string|null=null;
 if(!antigo){
  const lista=await uazListarInstancias().catch(()=>null);
  if(!lista)throw Error('Não foi possível conferir na UAZAPI se a criação interrompida chegou a criar a conexão. Nada foi criado.');
  const achadas=lista.filter(i=>i.name===nome);
  if(achadas.length>1)throw Error('A UAZAPI tem mais de uma conexão com o nome deste espaço. Revise no painel da UAZAPI antes de continuar.');
  token=achadas[0]?.token??null;
 }
 // Marca antes de criar no provedor; a troca só vale se o espaço não mudou no meio do caminho.
 const base=db.from('uazapi_instancias').update({status:'criacao_incerta'}).eq('id',id).eq('user_id',c.userId);
 const marca=await (antigo?base.eq('token',antigo):base.is('token',null)).select('id').maybeSingle();
 if(marca.error||!marca.data)throw Error('O espaço mudou enquanto era recuperado. Atualize a página e tente de novo.');
 if(!token)token=(await uazInitInstance(nome).catch((e:unknown)=>{if(e instanceof UazApiError&&e.status===429)throw Error(LIMITE_UAZAPI);throw e;})).token;
 await acessoConexaoMimo(c);
 const salvo=await db.from('uazapi_instancias').update({token,status:'disconnected'}).eq('id',id).eq('user_id',c.userId).eq('status','criacao_incerta').select('id').maybeSingle();
 if(salvo.error||!salvo.data)throw Error('Recuperação pendente de revisão. Não tente de novo automaticamente.');
 return {id,renovado:true};
}
export async function confirmarAuxiliar(c:Context,input:ConfirmarAuxiliar){
 const {a,db}=await recursos(c);const i=await selecionada(db,c.userId,input.id);
 const s=await uazStatus(i.token,AbortSignal.timeout(7000));const numero=numeroConectado(s.profileNumber);const hash=await hashTokenMimo(i.token);
 if(s.status!=='connected'||!numero||numero!==input.numero)throw Error('Número ao vivo mudou ou não está identificado. Confira novamente.');
 verificarDesafioNumeroMimo(input.desafio,a.empresaId,c.userId,contextoDesafioAuxiliar(hash,i.id,input.finalidade),numero);
 if(!process.env.UAZAPI_WEBHOOK_SECRET)throw Error('Recebimento autenticado não configurado.');
 await uazUpdateWebhook(i.token,publicWebhookUrl(),['messages'],{incluirEnviosApi:true});
 await acessoConexaoMimo(c);await selecionada(db,c.userId,input.id);
 const r=await comercialV2(db).rpc('mimo_comercial_vincular',{_empresa:a.empresaId,_ator:c.userId,_instancia:i.id,_hash:hash,_numero:numero,_finalidade:input.finalidade});
 if(r.error||!r.data)throw Error('Vínculo não confirmado. Atualize e confira identidade, finalidade e conflitos.');
 return {id:r.data};
}
export async function configurarAviso(c:Context,input:unknown){
 const {avisoConfigSchema}=await import('./mimo-comercial-v2');const data=avisoConfigSchema.parse(input);
 const a=await exigirMimo(c.supabase,c.userId);
 if(!['administrador','gestor'].includes(a.papel))throw Error('Somente gestão configura avisos internos.');
 if(!await capacidadeComercial(c.supabase,a.empresaId))throw Error(COMERCIAL_PENDENTE);
 const r=await comercialV2(c.supabase).rpc('mimo_follow_aviso_configurar',{_empresa:a.empresaId,_dados:data as unknown as Json});
 if(r.error||r.data===null)throw Error('Configuração não salva. Confira membro ativo, remetente confirmado e versão.');
 return {versao:r.data,ativo:false as const};
}
export async function ativarAviso(c:Context,input:unknown){
 const {avisoAtivarSchema}=await import('./mimo-comercial-v2');const data=avisoAtivarSchema.parse(input);
 const a=await exigirMimo(c.supabase,c.userId);if(!['administrador','gestor'].includes(a.papel))throw Error('Somente gestão configura avisos internos.');
 if(data.ativo&&process.env.MIMO_FOLLOW_AVISOS_WORKER!=='ativo')throw Error('Envios ainda pausados na hospedagem. Confira o teste interno e o agendamento antes de ativar.');
 if(!await capacidadeComercial(c.supabase,a.empresaId))throw Error(COMERCIAL_PENDENTE);
 const r=await comercialV2(c.supabase).rpc('mimo_follow_aviso_ativar',{_empresa:a.empresaId,_membro:data.membro,_versao:data.versao,_ativo:data.ativo});
 if(r.error||r.data===null)throw Error('Ativação não confirmada. Atualize e confira remetente, destino e versão.');return {versao:r.data};
}
