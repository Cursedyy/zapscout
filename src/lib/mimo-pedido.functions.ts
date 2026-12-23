import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { calcularPedido, cartaoSemJuros, pendenciasPedido, CATALOGO, MODELOS, modeloSchema, novoPedido, pagamentoSchema, pedidoSchema, produtoSchema, validarSalvar, type PedidoSalvo, type Recebimento } from '@/lib/mimo-pedido';
import { brindeSchema, buscaSegura, caixaTipoSchema, CAIXAS_PADRAO, comCaixaGeleias, erroCatalogo, erroSalvar, erroTransicao, filtroPedidosSchema, indicadoresTira, intervalo, motivoCancelamentoSchema, ORDENS, podeConfirmarRecebimento, podeVerProposta, restaurarVersao, snapshotCliente, documentoPorPapel, brindesPorPapel, prepararDocumento, prepararCaixas, prepararResponsavel, ehGestao, podeCadastrarCaixa, configuracaoPorPapel } from '@/lib/mimo-tira-regras';
import type { Json } from '@/integrations/supabase/types';
import { abaDoPedido, ABAS_PEDIDOS, hojeSaoPaulo, type AbaPedidos } from '@/lib/mimo-pedidos-pagamento-frete';
import { lerPaginasComerciais } from '@/lib/mimo-comercial-paginacao';
import type { ContextoPedido } from '@/lib/mimo-pedidos-contexto.server';

export const carregarTiraMimo=createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const {exigirMimo}=await import('@/lib/mimo-leads.server');const acesso=semMarketing(await exigirMimo(context.supabase,context.userId));
  const {tiraClient}=await import('@/lib/mimo-pedido-db');const db=tiraClient(context.supabase);
  const config=await db.from('mimo_tira_config_segura').select('*').eq('empresa_id',acesso.empresaId).maybeSingle();
  const ausente=config.error?.code==='PGRST205'||config.error?.code==='42P01';
  if(config.error&&!ausente)throw new Error('Não foi possível carregar as configurações comerciais.');
  const {data:leads,error:erroLeads}=await context.supabase.from('mimo_leads').select('id,nome_empresa,nome_contato,telefone,telefone_normalizado,responsavel_id,estado,ramo').eq('empresa_id',acesso.empresaId).order('updated_at',{ascending:false}).limit(50);
  if(erroLeads)throw new Error('Não foi possível carregar os clientes autorizados.');
  const {tiraPersistenciaAtiva}=await import('@/lib/mimo-tira.server');const pedidos:PedidoSalvo[]=[];
  const {configJadlog}=await import('./mimo-jadlog.server');
  // Equipe que pode responder por pedidos; falha aqui não impede abrir o tira-pedido.
  const {nomesResponsaveis}=await import('@/lib/mimo-pedidos-contexto.server');const responsaveis=[...(await nomesResponsaveis(context.supabase,acesso).catch(()=>new Map<string,string>())).entries()].map(([id,nome])=>({id,nome}));
  const {configFrenet}=await import('./mimo-frenet.server');
  return {...acesso,jadlogConfigurada:!!configJadlog(),frenetConfigurada:!!configFrenet(),disponivel:tiraPersistenciaAtiva()&&!ausente,estruturasDisponiveis:!ausente,leads:leads??[],pedidos,catalogo:config.data?z.array(produtoSchema).parse(config.data.catalogo):CATALOGO,modelos:config.data?z.array(modeloSchema).parse(config.data.modelos):MODELOS,taxas:config.data?z.array(z.number().int().min(0).max(9999)).length(12).parse(config.data.taxas):Array.from({length:12},(_,i)=>i===0?313:i<6?368:589),brindes:brindesPorPapel(config.data?z.array(brindeSchema).parse(config.data.brindes):[],acesso.papel),caixas:comCaixaGeleias(config.data?z.array(caixaTipoSchema).parse(config.data.caixas):CAIXAS_PADRAO),configVersao:config.data?.updated_at??null,responsaveis};
});
export const salvarPedidoMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({id:z.string().uuid(),versao:z.number().int().min(0),pedido:pedidoSchema}).strict().parse(v)).handler(async({data,context})=>{
  const {exigirAtivacaoTira}=await import('@/lib/mimo-tira.server');exigirAtivacaoTira();
  const {exigirMimo}=await import('@/lib/mimo-leads.server');const acesso=semMarketing(await exigirMimo(context.supabase,context.userId));const {tiraClient}=await import('@/lib/mimo-pedido-db');const db=tiraClient(context.supabase);
  let pix:Recebimento=null;if(data.versao){const atual=await db.from('mimo_tira_pedidos_seguros').select('pix,status').eq('id',data.id).eq('empresa_id',acesso.empresaId).single();if(atual.error)throw new Error('Pedido indisponível.');pix=atual.data.pix as Recebimento;const erro=erroSalvar(acesso.papel,atual.data.status as PedidoSalvo['status'],data.pedido);if(erro)throw new Error(erro);}
  // Pedido novo: só estados comerciais. Pedido salvo já foi conferido acima com o estado atual.
  const regra=data.versao?null:erroSalvar(acesso.papel,null,data.pedido);if(regra)throw new Error(regra);validarSalvar(data.pedido,pix);
  const {data:lead,error:erroLead}=await context.supabase.from('mimo_leads').select('id,nome_empresa,responsavel_id').eq('id',data.pedido.leadId??'').eq('empresa_id',acesso.empresaId).single();if(erroLead||!lead)throw new Error('Cliente indisponível.');
  const {supabaseAdmin:adminFinanceiro}=await import('@/integrations/supabase/client.server');
  const priv=tiraClient(adminFinanceiro);const [cfg,old]=await Promise.all([priv.from('mimo_tira_config').select('*').eq('empresa_id',acesso.empresaId).maybeSingle(),data.versao?priv.from('mimo_tira_pedidos').select('documento').eq('empresa_id',acesso.empresaId).eq('id',data.id).single():Promise.resolve({data:null,error:null})]);
  if(cfg.error||old.error)throw new Error('Não foi possível validar as condições comerciais.');
  const canonical=prepararDocumento(data.pedido,acesso.papel,cfg.data?z.array(produtoSchema).parse(cfg.data.catalogo):CATALOGO,cfg.data?z.array(brindeSchema).parse(cfg.data.brindes):[],cfg.data?z.array(z.number().int().min(0).max(9999)).length(12).parse(cfg.data.taxas):Array.from({length:12},(_,i)=>i===0?313:i<6?368:589),old.data?pedidoSchema.parse(old.data.documento):null);
  const caixasValidadas=prepararCaixas(canonical,comCaixaGeleias(cfg.data?z.array(caixaTipoSchema).parse(cfg.data.caixas):CAIXAS_PADRAO),old.data?pedidoSchema.parse(old.data.documento):null);
  const {validarComprovantesJadlog,configJadlog}=await import('./mimo-jadlog.server');validarComprovantesJadlog(caixasValidadas,old.data?pedidoSchema.parse(old.data.documento):null,acesso.empresaId,context.userId,configJadlog());
  const {validarComprovantesFrenet,configFrenet}=await import('./mimo-frenet.server');validarComprovantesFrenet(caixasValidadas,old.data?pedidoSchema.parse(old.data.documento):null,acesso.empresaId,context.userId,configFrenet());
  const anteriorDoc=old.data?pedidoSchema.parse(old.data.documento):null,escolhido=data.pedido.responsavelPedidoId??null;
  const {nomesResponsaveis}=await import('@/lib/mimo-pedidos-contexto.server');const equipe=ehGestao(acesso.papel)&&escolhido&&escolhido!==(anteriorDoc?.responsavelPedidoId??null)?new Set((await nomesResponsaveis(context.supabase,acesso)).keys()):new Set<string>();
  // A aprovação de crédito nunca vem do navegador: segue a gravada; mudou a condição, a assinatura deixa de conferir.
  const {credito:_enviado,...semCredito}=prepararResponsavel(caixasValidadas,acesso.papel,anteriorDoc,equipe);void _enviado;
  const documento={...semCredito,cliente:lead.nome_empresa,responsavelId:lead.responsavel_id,...(anteriorDoc?.credito?{credito:anteriorDoc.credito}:{})};validarSalvar(documento,pix);
  const t=calcularPedido(documento);const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const svc=tiraClient(supabaseAdmin);const {salvarResiliente}=await import('@/lib/mimo-tira-salvar-resiliente');
  // Banco lento: confere se a versão esperada já foi gravada por este usuário antes de repetir (nunca duplica).
  const conferir=async()=>{const v=await svc.from('mimo_tira_versoes').select('autor_id').eq('empresa_id',acesso.empresaId).eq('pedido_id',data.id).eq('versao',data.versao+1).maybeSingle();return v.error?null:v.data?v.data.autor_id===context.userId:false;};
  const r=await salvarResiliente(()=>svc.rpc('mimo_tira_salvar',{_empresa:acesso.empresaId,_ator:context.userId,_id:data.id,_versao:data.versao,_documento:documento as unknown as Json,_total:t.total,_produtos:t.produtos,_frete:t.frete}),conferir,()=>({id:data.id}));
  if(r.error||!r.data){const {mensagemErroTira,MENSAGEM_SEM_JUROS_PENDENTE,semJurosPendenteNoBanco,MENSAGEM_SUFRAMA_PENDENTE,suframaPendenteNoBanco}=await import('@/lib/mimo-tira-erros');if(suframaPendenteNoBanco(r.error,!!documento.suframa))throw new Error(MENSAGEM_SUFRAMA_PENDENTE);if(semJurosPendenteNoBanco(r.error,cartaoSemJuros(documento.pagamento)))throw new Error(MENSAGEM_SEM_JUROS_PENDENTE);throw new Error(mensagemErroTira(r.error,'salvar',documento.status==='rascunho'?[]:pendenciasPedido(documento,pix)));};
  // Pedido que vende fecha o lead no CRM (pedido_fechado com valor e data).
  await (await import('@/lib/mimo-pedidos-confirmados.server')).fecharLeadPeloPedidoMimo(acesso.empresaId,r.data.id);return {id:r.data.id};
});
export const configurarTiraMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({versao:z.string().nullable(),catalogo:z.array(produtoSchema).min(1).max(200),modelos:z.array(modeloSchema).max(50),taxas:z.array(z.number().int().min(0).max(9999)).length(12),brindes:z.array(brindeSchema).max(200),caixas:z.array(caixaTipoSchema).min(1).max(20)}).parse(v)).handler(async({data,context})=>{
  const {exigirAtivacaoTira}=await import('@/lib/mimo-tira.server');exigirAtivacaoTira();const {exigirMimo}=await import('@/lib/mimo-leads.server');const a=semMarketing(await exigirMimo(context.supabase,context.userId));if(!podeCadastrarCaixa(a.papel))throw new Error('Só administrador ou gestor altera configurações.');const {tiraClient}=await import('@/lib/mimo-pedido-db');const anterior=await tiraClient(context.supabase).from('mimo_tira_config_segura').select('catalogo').eq('empresa_id',a.empresaId).maybeSingle();if(anterior.error)throw new Error('Configuração indisponível.');if(new Set(data.brindes.map(b=>b.id)).size!==data.brindes.length||new Set(data.caixas.map(c=>c.id)).size!==data.caixas.length)throw new Error('Códigos de configuração repetidos.');const errCat=ehGestao(a.papel)&&erroCatalogo(anterior.data?z.array(produtoSchema).parse(anterior.data.catalogo):CATALOGO,data.catalogo);if(errCat)throw new Error(errCat);
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const priv=tiraClient(supabaseAdmin);
  const enviada={catalogo:data.catalogo as unknown as Json,modelos:data.modelos as unknown as Json,taxas:data.taxas as Json,brindes:data.brindes as unknown as Json,caixas:data.caixas as unknown as Json};let config=enviada;
  if(!ehGestao(a.papel)){const atual=await priv.from('mimo_tira_config').select('catalogo,modelos,taxas,brindes,caixas').eq('empresa_id',a.empresaId).maybeSingle();if(atual.error||!atual.data)throw new Error('Configuração indisponível.');config=configuracaoPorPapel(a.papel,enviada,atual.data);}
  const r=await priv.rpc('mimo_tira_configurar',{_empresa:a.empresaId,_ator:context.userId,_versao:data.versao as unknown as string,_catalogo:config.catalogo,_modelos:config.modelos,_taxas:config.taxas,_brindes:config.brindes,_caixas:config.caixas});if(r.error)throw new Error('Não foi possível salvar. Reabra as configurações antes de tentar novamente.');return {salvo:true};
});
export const receberPedidoMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({id:z.string().uuid(),versao:z.number().int().min(1),operacao:z.string().uuid(),valor:z.number().int().positive().max(100_000_000)}).parse(v)).handler(async({data,context})=>{
  const {exigirAtivacaoTira}=await import('@/lib/mimo-tira.server');exigirAtivacaoTira();const {exigirMimo}=await import('@/lib/mimo-leads.server');const a=semMarketing(await exigirMimo(context.supabase,context.userId));const {tiraClient}=await import('@/lib/mimo-pedido-db');
  const {data:pedido,error}=await tiraClient(context.supabase).from('mimo_tira_pedidos_seguros').select('id,lead_id,versao,status').eq('empresa_id',a.empresaId).eq('id',data.id).single();
  if(error||!pedido||!podeConfirmarRecebimento(a.papel,pedido.status as PedidoSalvo['status'])||pedido.versao!==data.versao)throw new Error('Pedido indisponível ou alterado. Reabra antes de confirmar.');
  const {data:lead,error:erroLead}=await context.supabase.from('mimo_leads').select('id').eq('empresa_id',a.empresaId).eq('id',pedido.lead_id).single();
  if(erroLead||!lead)throw new Error('Acesso negado.');
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const r=await tiraClient(supabaseAdmin).rpc('mimo_tira_receber',{_empresa:a.empresaId,_ator:context.userId,_id:data.id,_versao:data.versao,_operacao:data.operacao,_valor:data.valor});if(r.error)throw new Error('Não foi possível confirmar. Reabra o pedido e confira o valor.');return {salvo:true};
});
export const historicoPedidoMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({id:z.string().uuid()}).parse(v)).handler(async({data,context})=>{
  const {exigirMimo}=await import('@/lib/mimo-leads.server');const a=semMarketing(await exigirMimo(context.supabase,context.userId));const {tiraPersistenciaAtiva}=await import('@/lib/mimo-tira.server');if(!tiraPersistenciaAtiva())return [];const {tiraClient}=await import('@/lib/mimo-pedido-db');const r=await tiraClient(context.supabase).from('mimo_tira_versoes_seguras').select('*').eq('empresa_id',a.empresaId).eq('pedido_id',data.id).order('versao',{ascending:false});if(r.error)throw new Error('Não foi possível carregar o histórico.');return (r.data??[]).map(v=>({...v,documento:documentoPorPapel(pedidoSchema.parse(v.documento),a.papel)}));
});const statusEnum=z.enum(['rascunho','aguardando_pagamento','confirmado','faturado','enviado','entregue','cancelado']);
const mapear=(p:{documento:Json;pix:Json;recebimentos:Json}&Record<string,unknown>)=>{const documento=pedidoSchema.parse(p.documento);return {...p,documento,status:documento.status,pix:p.pix as Recebimento,recebimentos:p.recebimentos as Recebimento[]} as unknown as PedidoSalvo;};
export const listarPedidosMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>filtroPedidosSchema.parse(v)).handler(async({data,context})=>{
  const {exigirMimo}=await import('@/lib/mimo-leads.server');const a=semMarketing(await exigirMimo(context.supabase,context.userId));const {tiraPersistenciaAtiva}=await import('@/lib/mimo-tira.server');
  if(!tiraPersistenciaAtiva())return {disponivel:false,itens:[] as PedidoSalvo[],total:0,indicadores:indicadoresTira([]),contextoPedidos:{} as Record<string,ContextoPedido>,abas:null};
  const {tiraClient}=await import('@/lib/mimo-pedido-db');const db=tiraClient(context.supabase);const {de,ate}=intervalo(data);const [col,asc]=ORDENS[data.ordem];
  const filtrar=(colunas:'*')=>{let q=db.from('mimo_tira_pedidos_seguros').select(colunas,{count:'exact'}).eq('empresa_id',a.empresaId);
  if(data.status)q=q.eq('status',data.status);if(data.inicio)q=q.gte('created_at',`${data.inicio}T00:00:00-03:00`);if(data.fim)q=q.lte('created_at',`${data.fim}T23:59:59.999-03:00`);
  const b=buscaSegura(data.busca);if(/^\d{1,12}$/.test(b))q=q.eq('numero',Number(b));else if(b)q=q.ilike('documento->>cliente',`%${b}%`);
  return q.order(col,{ascending:asc}).order('id',{ascending:true});};
  // A aba depende do pagamento e da data de hoje: lê só os campos de cobrança de todos os pedidos do filtro e depois a página.
  let abas:Record<AbaPedidos,number>|null=null,ids:string[]=[];
  if(data.aba){
    const linhas=await lerPaginasComerciais((i,f)=>filtrar('id,status,total,recebimentos,pagamento:documento->pagamento' as '*').range(i,f)) as unknown as {id:string;status:PedidoSalvo['status'];total:number;recebimentos:Recebimento[]|null;pagamento:unknown}[];
    const hoje=hojeSaoPaulo(),contagem=Object.fromEntries(Object.keys(ABAS_PEDIDOS).map(k=>[k,0])) as Record<AbaPedidos,number>;
    for(const {pagamento,...p} of linhas){const aba=abaDoPedido({...p,documento:{pagamento:pagamentoSchema.catch(novoPedido().pagamento).parse(pagamento)}},hoje);contagem.todos++;contagem[aba]++;if(data.aba==='todos'||data.aba===aba)ids.push(p.id);}
    abas=contagem;ids=ids.slice(de,ate+1);
  }
  const r=data.aba?await filtrar('*').in('id',ids):await filtrar('*').range(de,ate);if(r.error)throw new Error('Não foi possível carregar os pedidos.');
  const itens=(r.data??[]).map(x=>{const p=mapear(x);return {...p,documento:documentoPorPapel(p.documento,a.papel)};});
  const contextoPedidos:Record<string,ContextoPedido>=data.incluirContexto?await (await import('./mimo-pedidos-contexto.server')).contextoDosPedidos(context.supabase,a,itens):{};
  return {disponivel:true,itens,total:abas&&data.aba?abas[data.aba]:r.count??0,indicadores:indicadoresTira(itens),contextoPedidos,abas};
});
export const alterarStatusPedidoMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({id:z.string().uuid(),versao:z.number().int().min(1),status:statusEnum,motivo:z.string().max(1000).nullable(),faturadoEm:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const d=new Date(v+'T12:00:00Z');return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v;},'Data inválida.').nullable()}).parse(v)).handler(async({data,context})=>{
  const {exigirAtivacaoTira}=await import('@/lib/mimo-tira.server');exigirAtivacaoTira();const {exigirMimo}=await import('@/lib/mimo-leads.server');const a=semMarketing(await exigirMimo(context.supabase,context.userId));const {tiraClient}=await import('@/lib/mimo-pedido-db');
  const atual=await tiraClient(context.supabase).from('mimo_tira_pedidos_seguros').select('*').eq('empresa_id',a.empresaId).eq('id',data.id).single();if(atual.error||!atual.data||atual.data.versao!==data.versao)throw new Error('Pedido indisponível ou alterado. Reabra antes de continuar.');
  const p=mapear(atual.data);const doc={...p.documento,pagamento:{...p.documento.pagamento,faturadoEm:data.status==='faturado'?(data.faturadoEm??p.documento.pagamento.faturadoEm):p.documento.pagamento.faturadoEm}};
  const erro=erroTransicao(a.papel,p.status,data.status,doc,p.pix);if(erro)throw new Error(erro);
  const motivo=data.status==='cancelado'?motivoCancelamentoSchema.parse(data.motivo??''):null;
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const r=await tiraClient(supabaseAdmin).rpc('mimo_tira_status',{_empresa:a.empresaId,_ator:context.userId,_id:data.id,_versao:data.versao,_status:data.status,_motivo:motivo as unknown as string,_faturado:doc.pagamento.faturadoEm as unknown as string});
  if(r.error){const {mensagemErroTira}=await import('@/lib/mimo-tira-erros');throw new Error(mensagemErroTira(r.error,'alterar o estado',pendenciasPedido(doc,p.pix)));};
  await (await import('@/lib/mimo-pedidos-confirmados.server')).fecharLeadPeloPedidoMimo(a.empresaId,data.id);return {salvo:true};
});
export const restaurarVersaoMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({id:z.string().uuid(),versaoAtual:z.number().int().min(1),versaoOrigem:z.number().int().min(1)}).parse(v)).handler(async({data,context})=>{
  const {exigirAtivacaoTira}=await import('@/lib/mimo-tira.server');exigirAtivacaoTira();const {exigirMimo}=await import('@/lib/mimo-leads.server');const a=semMarketing(await exigirMimo(context.supabase,context.userId));const {tiraClient}=await import('@/lib/mimo-pedido-db');const db=tiraClient(context.supabase);
  const [atual,origem]=await Promise.all([db.from('mimo_tira_pedidos_seguros').select('*').eq('empresa_id',a.empresaId).eq('id',data.id).single(),db.from('mimo_tira_versoes_seguras').select('documento').eq('empresa_id',a.empresaId).eq('pedido_id',data.id).eq('versao',data.versaoOrigem).single()]);
  if(atual.error||origem.error||!atual.data||atual.data.versao!==data.versaoAtual)throw new Error('Versão indisponível ou pedido alterado.');
  const p=mapear(atual.data);const {supabaseAdmin:adminRestauracao}=await import('@/integrations/supabase/client.server');const original=await tiraClient(adminRestauracao).from('mimo_tira_versoes').select('documento').eq('empresa_id',a.empresaId).eq('pedido_id',data.id).eq('versao',data.versaoOrigem).single();if(original.error)throw new Error('Versão indisponível.');const {documento,refazerFrete}=restaurarVersao(p.status,pedidoSchema.parse(original.data.documento),a.papel);
  const {data:lead}=await context.supabase.from('mimo_leads').select('nome_empresa,responsavel_id').eq('empresa_id',a.empresaId).eq('id',p.lead_id).single();if(!lead)throw new Error('Acesso negado.');
  const doc={...documento,leadId:p.lead_id,cliente:lead.nome_empresa,responsavelId:lead.responsavel_id,responsavelPedidoId:p.documento.responsavelPedidoId??null,credito:undefined,...(p.documento.credito?{credito:p.documento.credito}:{})};if(!doc.credito)Reflect.deleteProperty(doc,'credito');validarSalvar(doc,p.pix);const t=calcularPedido(doc);
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const r=await tiraClient(supabaseAdmin).rpc('mimo_tira_salvar',{_empresa:a.empresaId,_ator:context.userId,_id:data.id,_versao:data.versaoAtual,_origem:data.versaoOrigem,_documento:doc as unknown as Json,_total:t.total,_produtos:t.produtos,_frete:t.frete});
  if(r.error)throw new Error('Não foi possível restaurar. Reabra o pedido.');return {refazerFrete};
});
export const emitirPropostaMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({id:z.string().uuid(),versao:z.number().int().min(1)}).parse(v)).handler(async({data,context})=>{
  const {exigirAtivacaoTira}=await import('@/lib/mimo-tira.server');exigirAtivacaoTira();const {exigirMimo}=await import('@/lib/mimo-leads.server');const a=semMarketing(await exigirMimo(context.supabase,context.userId));const {tiraClient}=await import('@/lib/mimo-pedido-db');
  const atual=await tiraClient(context.supabase).from('mimo_tira_pedidos_seguros').select('*').eq('empresa_id',a.empresaId).eq('id',data.id).single();if(atual.error||!atual.data||atual.data.versao!==data.versao)throw new Error('Salve e reabra o pedido antes de emitir.');
  const p=mapear(atual.data);if(!podeVerProposta(a.papel,context.userId,p.documento.responsavelId))throw new Error('Acesso negado.');const snap=snapshotCliente(p.documento);
  const bytes=new TextEncoder().encode(JSON.stringify(snap));const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
  const {gerarPdfProposta}=await import('@/lib/mimo-proposta');const pdf=await gerarPdfProposta({numero:String(p.numero),versao:data.versao,cliente:snap.cliente,pedido:snap});
  const arquivo=`${a.empresaId}/${data.id}/v${data.versao}-${hash.slice(0,16)}-${crypto.randomUUID()}.pdf`;const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  const upload=await supabaseAdmin.storage.from('mimo-propostas').upload(arquivo,pdf,{contentType:'application/pdf',upsert:false});if(upload.error)throw new Error('Arquivo privado indisponível. A proposta não foi emitida.');
  // A função devolve tabela: sem .single() a resposta é uma lista e o número se perde.
  const propostaId=crypto.randomUUID();const r=await tiraClient(supabaseAdmin).rpc('mimo_tira_proposta',{_empresa:a.empresaId,_ator:context.userId,_id:propostaId,_versao:data.versao,_pedido:data.id,_arquivo:arquivo,_hash:hash,_documento:snap as unknown as Json}).single();
  if(r.error)throw new Error('Não foi possível registrar a proposta.');return {id:propostaId,numero:r.data.numero,documento:snap,numeroPedido:p.numero};
});
export const listarPropostasMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({id:z.string().uuid()}).parse(v)).handler(async({data,context})=>{
  const {exigirMimo}=await import('@/lib/mimo-leads.server');const a=semMarketing(await exigirMimo(context.supabase,context.userId));const {tiraPersistenciaAtiva}=await import('@/lib/mimo-tira.server');if(!tiraPersistenciaAtiva())return [];
  const {tiraClient}=await import('@/lib/mimo-pedido-db');const r=await tiraClient(context.supabase).from('mimo_tira_propostas').select('id,numero,versao,created_at,autor_id,documento').eq('empresa_id',a.empresaId).eq('pedido_id',data.id).order('created_at',{ascending:false}).limit(100);
  if(r.error)throw new Error('Não foi possível carregar as propostas.');return (r.data??[]).map(x=>({...x,documento:pedidoSchema.parse(x.documento)}));
});

export const arquivoPropostaMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({id:z.string().uuid()}).parse(v)).handler(async({data,context})=>{
  const {exigirAtivacaoTira}=await import('@/lib/mimo-tira.server');exigirAtivacaoTira();const {exigirMimo}=await import('@/lib/mimo-leads.server');const a=semMarketing(await exigirMimo(context.supabase,context.userId));const {tiraClient}=await import('@/lib/mimo-pedido-db');
  const pr=await tiraClient(context.supabase).from('mimo_tira_propostas').select('arquivo,numero').eq('empresa_id',a.empresaId).eq('id',data.id).single();if(pr.error||!pr.data)throw new Error('Proposta indisponível.');
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const r=await supabaseAdmin.storage.from('mimo-propostas').download(pr.data.arquivo);if(r.error||!r.data)throw new Error('Arquivo indisponível.');
  const bytes=new Uint8Array(await r.data.arrayBuffer());if(bytes.length>5000000)throw new Error('Arquivo excede o limite.');let texto='';for(let i=0;i<bytes.length;i+=8192)texto+=String.fromCharCode(...bytes.subarray(i,i+8192));return {numero:pr.data.numero,base64:btoa(texto)};
});

// Marketing não acessa pedidos; o banco também recusa (mimo_tira_ator e leitura por cliente).
function semMarketing<T extends {papel:string}>(a:T):T{if(a.papel==='marketing'||a.papel==='lider_marketing')throw new Error('Acesso negado.');return a;}

export const buscarClientesTiraMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({busca:z.string().trim().max(200)}).parse(v)).handler(async({data,context})=>{
 const {exigirMimo}=await import('./mimo-leads.server');const a=semMarketing(await exigirMimo(context.supabase,context.userId));const {COLUNAS_CLIENTE_TIRA,filtrarClientesTira,filtroOrCliente,tokensBuscaCliente}=await import('./mimo-tira-clientes');const tokens=tokensBuscaCliente(data.busca);
 // Cada palavra precisa aparecer em algum campo (empresa, contato, telefone, estado ou ramo). O banco filtra de forma
 // tolerante a acentos e a conferência exata, sem acento, é feita por filtrarClientesTira.
 let q=context.supabase.from('mimo_leads').select(COLUNAS_CLIENTE_TIRA).eq('empresa_id',a.empresaId);for(const t of tokens)q=q.or(filtroOrCliente(t));
 const r=await q.order('updated_at',{ascending:false}).order('id').limit(tokens.length?400:50);if(r.error)throw Error('Não foi possível buscar clientes.');
 return filtrarClientesTira((r.data??[]) as unknown as import('./mimo-tira-clientes').ClienteTira[],data.busca).slice(0,50);
});
/** Primeira compra e recebimentos do pedido, para a tela mostrar a Política de Crédito como o servidor a aplica. */
export const contextoCreditoPedidoMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({id:z.string().uuid().nullable(),leadId:z.string().uuid().nullable(),cnpj:z.string().max(30)}).strict().parse(v)).handler(async({data,context})=>{
  const {exigirMimo}=await import('@/lib/mimo-leads.server');const a=semMarketing(await exigirMimo(context.supabase,context.userId));const {tiraPersistenciaAtiva}=await import('@/lib/mimo-tira.server');if(!tiraPersistenciaAtiva())return {primeiraCompra:true,recebido:0};
  // Só o pedido ou o lead que o usuário enxerga: a resposta é sim/não, sem dados de outros pedidos.
  if(data.leadId){const l=await context.supabase.from('mimo_leads').select('id').eq('empresa_id',a.empresaId).eq('id',data.leadId).maybeSingle();if(l.error||!l.data)throw new Error('Cliente indisponível.');}
  let recebimentos:Recebimento[]=[];if(data.id){const {tiraClient}=await import('@/lib/mimo-pedido-db');const r=await tiraClient(context.supabase).from('mimo_tira_pedidos_seguros').select('recebimentos').eq('empresa_id',a.empresaId).eq('id',data.id).maybeSingle();if(r.error)throw new Error('Pedido indisponível.');recebimentos=(r.data?.recebimentos as Recebimento[]|undefined)??[];}
  const {contextoCreditoMimo}=await import('./mimo-politica-credito.server');return contextoCreditoMimo(a.empresaId,{id:data.id,leadId:data.leadId,cnpj:data.cnpj,recebimentos});
});
/** Financeiro aprova o crédito do boleto; Diretoria registra exceção à política. Grava nova versão do pedido. */
export const aprovarCreditoPedidoMimo=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({id:z.string().uuid(),versao:z.number().int().min(1),tipo:z.enum(['financeiro','excecao']),motivo:z.string().trim().max(1000)}).strict().parse(v)).handler(async({data,context})=>{
  const {exigirAtivacaoTira}=await import('@/lib/mimo-tira.server');exigirAtivacaoTira();const {exigirMimo}=await import('@/lib/mimo-leads.server');const a=semMarketing(await exigirMimo(context.supabase,context.userId));const {tiraClient}=await import('@/lib/mimo-pedido-db');
  const atual=await tiraClient(context.supabase).from('mimo_tira_pedidos_seguros').select('*').eq('empresa_id',a.empresaId).eq('id',data.id).single();if(atual.error||!atual.data||atual.data.versao!==data.versao)throw new Error('Pedido indisponível ou alterado. Reabra antes de aprovar.');
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const priv=await tiraClient(supabaseAdmin).from('mimo_tira_pedidos').select('documento').eq('empresa_id',a.empresaId).eq('id',data.id).single();if(priv.error)throw new Error('Pedido indisponível.');
  const p=mapear(atual.data);const documento=pedidoSchema.parse(priv.data.documento);
  const {contextoCreditoMimo}=await import('./mimo-politica-credito.server');const {erroAprovarCredito,assinaturaCredito}=await import('./mimo-politica-credito');
  const ctx=await contextoCreditoMimo(a.empresaId,{id:p.id,leadId:p.lead_id,cnpj:documento.faturamento.cnpj,recebimentos:p.recebimentos});
  const erro=erroAprovarCredito(a.papel,data.tipo,p.status,documento,ctx,data.motivo);if(erro)throw new Error(erro);
  const doc={...documento,credito:{tipo:data.tipo,usuarioId:context.userId,em:new Date().toISOString(),motivo:data.motivo,assinatura:assinaturaCredito(documento)}};validarSalvar(doc,p.pix);const t=calcularPedido(doc);
  const r=await tiraClient(supabaseAdmin).rpc('mimo_tira_salvar',{_empresa:a.empresaId,_ator:context.userId,_id:data.id,_versao:data.versao,_documento:doc as unknown as Json,_total:t.total,_produtos:t.produtos,_frete:t.frete});
  if(r.error){const {mensagemErroTira}=await import('@/lib/mimo-tira-erros');throw new Error(mensagemErroTira(r.error,'salvar',[]));}return {salvo:true};
});
