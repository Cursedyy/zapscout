import { z } from 'zod';
import { normalizarTelefoneMimo } from './mimo-leads';
import { mensagemColetivaWhatsApp } from './whatsapp-grupos';
import { textoOpcaoAgente, TEXTO_MAIS_OPCOES } from './mimo-agente-opcoes';
export function numeroConectadoMimo(valor?: string | null) { try { return normalizarTelefoneMimo((valor ?? '').split('@')[0].split(':')[0]); } catch { return null; } }
/** UAZAPI echoes may prefix IDs with the sender. Strip only the confirmed sender's prefix. */
export function idEnvioMimo(id: string, numeroComercial: string) {
 const origem=numeroConectadoMimo(numeroComercial),prefixo=origem ? origem+':' : '';
 if(!prefixo||!id.startsWith(prefixo))return id;
 const sufixo=id.slice(prefixo.length);
 return /^[A-Za-z0-9_-]{1,160}$/.test(sufixo)?sufixo:id;
}
export const marcadorImagemWhatsApp = '[imagem]';
export const CATALOGO_CHAT_MIMO = 'Catálogo MiMo (PDF)';
export const PROPOSTA_CHAT_MIMO = 'Proposta MiMo (PDF)';
export function legendaPropostaChatMimo(numero: string) { return `${PROPOSTA_CHAT_MIMO} · ${numero}`; }
/** Exact caption of a document the panel sends: the catalog, or a proposal with its number. */
export function ehDocumentoChatMimo(texto: string) {
 const prefixo = legendaPropostaChatMimo('');
 return texto === CATALOGO_CHAT_MIMO || (texto.startsWith(prefixo) && /^[A-Z0-9-]{1,40}$/.test(texto.slice(prefixo.length)));
}
/** What the seller reads for each result of a chat send. */
export const MENSAGENS_ENVIO_MIMO = {
 enviada: 'Mensagem enviada ao WhatsApp.',
 cancelada: 'A conversa mudou antes do envio. Confira as mensagens recentes e tente novamente.',
 falha: 'Não foi possível enviar. Tente novamente.',
 incerta: 'O WhatsApp ainda não confirmou o envio. Confira o histórico antes de tentar de novo.',
 em_andamento: 'Já existe um envio em andamento. Aguarde a atualização da conversa.',
 envio_pendente: 'Existe um envio aguardando confirmação nesta conversa.',
 linha_indisponivel: 'A linha de envio está indisponível. Confira sua conexão no menu WhatsApp ou fale com a gestão.',
 destino_indisponivel: 'Confira o telefone cadastrado neste lead antes de enviar.',
 bloqueada: 'Este contato pediu para parar de receber mensagens.',
 indisponivel: 'Atendimento pessoal indisponível; nenhuma mensagem foi enviada.',
 catalogo_indisponivel: 'O catálogo em PDF está indisponível. Peça à gestão para conferir o material publicado.',
 proposta_indisponivel: 'O PDF da proposta está indisponível. Emita a proposta de novo.',
 erro: 'Não foi possível consultar o resultado. Tente novamente para verificar a mesma mensagem.',
};
/** Store the media kind and its caption. Files and provider URLs stay out of the conversation. */
export function conteudoRecebidoMimo(item: unknown, texto: string) {
 const m=item&&typeof item==='object'?item as Record<string,unknown>:{};
 const interno=m.message&&typeof m.message==='object'?m.message as Record<string,unknown>:m;
 const tipo = String(m.messageType ?? m.type ?? interno.messageType ?? interno.type ?? '').toLowerCase();
 const midia = String(m.mediaType ?? interno.mediaType ?? m.mimetype ?? interno.mimetype ?? '').toLowerCase();
 if(interno.documentMessage||/document/.test(`${tipo} ${midia}`)) {
  const documento = (interno.documentMessage ?? interno.content ?? m.content) as { caption?: unknown; Caption?: unknown } | undefined;
  const legenda = [texto, m.text, documento?.caption, documento?.Caption]
   .find((valor): valor is string => typeof valor === 'string' && ehDocumentoChatMimo(valor));
  if (legenda && m.wasSentByApi === true && (m.fromMe === true || (m.key as { fromMe?: unknown } | undefined)?.fromMe === true))
   return legenda;
  return '[anexo indisponivel]';
 }
 if(interno.stickerMessage||/sticker/.test(tipo))return '[anexo indisponivel]';
 if(interno.audioMessage||/audio|ptt/.test(`${tipo} ${midia}`))return '[audio]';
 if(interno.videoMessage||/video|document|sticker/.test(`${tipo} ${midia}`))return '[anexo indisponivel]';
 if(interno.imageMessage||[tipo, midia].some((valor) => /^(image(?:message)?|image\/.+)$/.test(valor))) {
  const imagem = (interno.imageMessage ?? interno.content ?? m.content) as { caption?: unknown; Caption?: unknown } | undefined;
  const legenda = [imagem?.caption, imagem?.Caption, interno.text, m.text]
   .find((valor): valor is string => typeof valor === 'string' && valor.trim().length > 0);
  return legenda ? `${marcadorImagemWhatsApp} ${legenda.trim()}` : marcadorImagemWhatsApp;
 }
 if (/image/.test(`${tipo} ${midia}`)) return '[anexo indisponivel]';
 const bruto = conteudoBrutoMimo(interno) ?? conteudoBrutoMimo(m);
 const botao = interno.buttonsResponseMessage ?? bruto?.buttonsResponseMessage;
 const resposta = botao && typeof botao === 'object'
  ? botao as { selectedButtonId?: unknown; selectedDisplayText?: unknown }
  : undefined;
 const lista = interno.listResponseMessage ?? bruto?.listResponseMessage ?? bruto;
 const itemLista = lista && typeof lista === 'object'
  ? (lista as { singleSelectReply?: { selectedRowId?: unknown } }).singleSelectReply
  : undefined;
 const selecao = [
  m.buttonOrListid, m.buttonOrListId, interno.buttonOrListid, interno.buttonOrListId,
  resposta?.selectedButtonId, bruto?.selectedButtonId, itemLista?.selectedRowId,
 ].map(textoOpcaoAgente).find(Boolean);
 if (selecao) return selecao;
 if (typeof resposta?.selectedDisplayText === 'string' && resposta.selectedDisplayText.trim())
  return resposta.selectedDisplayText;
 return texto;
}
const textoRefMimo=(v:unknown)=>typeof v==='string'&&v.trim()?v.replace(/\s+/g,' ').trim().slice(0,300):undefined;
/** UAZAPI delivers the raw WhatsApp message in `content` (object or JSON string). */
function conteudoBrutoMimo(m:Record<string,unknown>):Record<string,unknown>|null{
 const c=m.content;
 if(c&&typeof c==='object')return c as Record<string,unknown>;
 if(typeof c==='string'&&c.length<=20000&&c.trimStart().startsWith('{')){try{const o=JSON.parse(c);return o&&typeof o==='object'?o:null;}catch{return null;}}
 return null;
}
/** Authenticated provider metadata is preserved as evidence, never inferred attribution. */
export function referenciaAnuncioMimo(item: unknown) {
 if(!item||typeof item!=='object')return null;
 const m=item as Record<string,unknown>;
 const body=m.message&&typeof m.message==='object'?m.message as Record<string,unknown>:m;
 const ext=body.extendedTextMessage as {contextInfo?:{externalAdReply?:unknown}}|undefined;
 const contexto=body.contextInfo as {externalAdReply?:unknown}|undefined;
 const bruto=conteudoBrutoMimo(m);
 const brutoCtx=(bruto?.contextInfo??(bruto?.extendedTextMessage as {contextInfo?:unknown}|undefined)?.contextInfo) as {externalAdReply?:unknown}|undefined;
 for(const ref of [m.referral,contexto?.externalAdReply,ext?.contextInfo?.externalAdReply,brutoCtx?.externalAdReply]) {
  if(!ref||typeof ref!=='object')continue;
  const r=ref as Record<string,unknown>,id=r.source_id??r.sourceId??r.sourceID,url=r.source_url??r.sourceUrl??r.sourceURL;
  if(typeof id!=='string'||!id||id.length>200||typeof url!=='string')continue;
  try {
   const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||!["facebook.com","instagram.com","fb.me"].some(d=>u.hostname===d||u.hostname.endsWith('.'+d)))continue;
   const titulo=textoRefMimo(r.headline??r.title),descricao=textoRefMimo(r.body),tipo=textoRefMimo(r.source_type??r.sourceType);
   // Click ID do anúncio (Click-to-WhatsApp): o Meta liga venda e anúncio por ele na Conversions API.
   const clid=r.ctwa_clid??r.ctwaClid??r.ctwaclid,ctwa_clid=typeof clid==='string'&&/^[\w.~-]{1,500}$/.test(clid)?clid:undefined;
   return {id,url:u.href.slice(0,1000),fonte:'metadado_whatsapp' as const,...(titulo?{titulo}:{}),...(descricao?{descricao}:{}),...(tipo?{tipo:tipo.slice(0,40)}:{}),...(ctwa_clid?{ctwa_clid}:{})};
  } catch{continue;}
 }
 return null;
}
const mensagemSchema=z.object({key:z.object({id:z.string().max(200).optional(),remoteJid:z.string().max(100).optional(),fromMe:z.union([z.boolean(),z.string(),z.number()]).optional(),senderPn:z.string().max(100).optional()}).passthrough().optional(),id:z.string().max(200).optional(),messageid:z.string().max(200).optional(),fromMe:z.union([z.boolean(),z.string(),z.number()]).optional(),remoteJid:z.string().max(100).optional(),from:z.string().max(100).optional(),chat:z.string().max(100).optional(),chatid:z.string().max(100).optional(),sender_pn:z.string().max(100).optional(),cleanedSenderPn:z.string().max(100).optional(),isGroup:z.boolean().optional(),pushName:z.string().max(200).optional(),senderName:z.string().max(200).optional(),messageTimestamp:z.union([z.number(),z.string()]).optional(),timestamp:z.union([z.number(),z.string()]).optional()}).passthrough();
export function mensagemMimo(item:unknown,texto:string,agora=new Date()) {
 if(mensagemColetivaWhatsApp(item))return null;
 const p=mensagemSchema.safeParse(item);if(!p.success)return null;const m=p.data;
 const jid=m.key?.remoteJid??m.remoteJid??m.from??m.chat??m.chatid??m.sender_pn;
 if(!jid||m.isGroup||jid.endsWith('@g.us')||jid.includes('broadcast'))return null;
 const real=jid.endsWith('@lid')?(m.sender_pn??m.cleanedSenderPn??m.key?.senderPn):jid;
 if(!real||real.endsWith('@lid')||real.includes('@')&&!real.endsWith('@s.whatsapp.net')&&!real.endsWith('@c.us'))return null;
 let telefone:string|null;try{telefone=normalizarTelefoneMimo(real.split('@')[0]);}catch{return null;}if(!telefone)return null;
 const id=m.key?.id??m.id??m.messageid;if(!id)return null;
 const direcao=m.key?.fromMe??m.fromMe;
 const raw=m.messageTimestamp??m.timestamp;let data=agora;
 if(raw!==undefined){const n=Number(raw);const parsed=Number.isFinite(n)?new Date(n<1e12?n*1000:n):new Date(raw);if(!Number.isNaN(parsed.getTime()))data=parsed;}
 if(data.getTime()>agora.getTime()+300000||data.getTime()<946684800000)return null;
 return {messageId:id,telefone,nome:m.pushName??m.senderName??'',texto:texto.slice(0,10000),contatoEm:data.toISOString(),fromMe:direcao===true||direcao==='true'||direcao===1};
}
export async function hashTokenMimo(token:string) {
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
/** The agent splits 4+ options into a second button message (uazSendMenu) that the queue
 * does not record. Its provider echo must not be read as a manual send, which would hand
 * the conversation to a human and silence the agent. Only API sends from the connected
 * number whose text is exactly that follow-up qualify. */
export function ecoOpcoesExtrasAgenteMimo(item: unknown, texto: string) {
 const m=item&&typeof item==='object'?item as Record<string,unknown>:{};
 const fromMe=m.fromMe===true||(m.key as { fromMe?: unknown } | undefined)?.fromMe===true;
 if(m.wasSentByApi!==true||!fromMe)return false;
 const conteudo=m.content&&typeof m.content==='object'?m.content as Record<string,unknown>:{};
 return [texto,m.text,conteudo.text,conteudo.contentText].some(
  v=>typeof v==='string'&&v.trim().startsWith(TEXTO_MAIS_OPCOES),
 );
}
