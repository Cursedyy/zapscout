import { z } from 'zod';

const inteiro = z.number().int().min(0).max(100_000_000);
export const produtoSchema = z.object({
  codigo: z.string().trim().min(1).max(30), nome: z.string().trim().min(2).max(200),
  categoria: z.string().max(80), descricao: z.string().max(2000).default(''),
  unidade: z.string().max(80), tipo: z.enum(['display','misturinha','outro']),
  pesoG: inteiro.nullable(), preco: inteiro.nullable(), ativo: z.boolean(),
  caixaP: z.number().int().min(1).max(1000).nullish(),
  caixaG: z.number().int().min(1).max(1000).nullish(),
  /** Marcado pela gestão: o produto continua no catálogo, mas não entra em pedidos novos. */
  semEstoque: z.boolean().optional(),
  /** Preço na tabela Distribuidor Regional; vazio = o produto não faz parte dessa tabela. */
  precoDistribuidor: inteiro.nullish(),
}).superRefine((p,c)=>{if(p.ativo&&(p.preco===null||p.pesoG===null||!p.unidade.trim()))c.addIssue({code:'custom',message:'Confirme preço, unidade e peso antes de ativar.'});});
export type Produto = z.infer<typeof produtoSchema>;
export const produtoSemEstoque = (p: Pick<Produto, 'semEstoque'>) => p.semEstoque === true;
/** Ativo, com dados comerciais e com estoque: pode entrar num pedido novo (venda ou bonificação). */
export const produtoVendavel = (p: Produto) => p.ativo && !produtoSemEstoque(p);
const iniciais: Array<[string,string,number,'display'|'misturinha']> = [
  ['M001','Barrinha Banana e Cacau',5670,'display'],['M002','Barrinha Maçã e Mamão',5910,'display'],['M003','Barrinha Tâmara e Maçã',5280,'display'],
  ['M004','Bolo Chocolate 300 g',1017,'misturinha'],['M006','Bolo Laranja 300 g',933,'misturinha'],['M007','Bolo Cenoura 300 g',982,'misturinha'],['M014','Bolo Rose Velvet 300 g',1538,'misturinha'],['M015','Bolo Milho 300 g',910,'misturinha'],
  ['M005','Panqueca Cenoura 300 g',1093,'misturinha'],['M008','Panqueca Beterraba 300 g',1093,'misturinha'],['M009','Panqueca Espinafre 300 g',1093,'misturinha'],['M016','Panqueca Cacau 300 g',1067,'misturinha'],
];
export const CATALOGO: Produto[] = iniciais.map(([codigo, nome, preco, tipo]) => {
  const display = tipo === 'display';
  return {
    codigo, nome, preco, tipo, categoria: display ? 'Barrinhas' : nome.startsWith('Bolo') ? 'Bolos' : 'Panquecas',
    unidade: display ? 'Display de 15' : 'Unidade', pesoG: display ? 450 : 300,
    caixaP: display ? 4 : 8, caixaG: display ? 8 : 16, ativo: true, descricao: '',
  };
});
for(const [inicio,fim,categoria] of [[17,19,'Snacks'],[20,23,'Macarrões'],[24,26,'Meu Primeiro Bolinho'],[27,29,'Temperinhos']] as const){for(let i=inicio;i<=fim;i++)CATALOGO.push({codigo:`M0${i}`,nome:`${categoria} · M0${i}`,categoria,unidade:'',pesoG:null,preco:null,ativo:false,tipo:'outro',descricao:''});}
for (const [codigo, sabor, preco] of [
  ['M030', 'morango', 3743], ['M031', 'amora', 3750],
  ['M032', 'uva', 3635], ['M033', 'ameixa', 3626],
] as const) {
  CATALOGO.push({
    codigo, nome: `Geleia de ${sabor} com fibras e zero adição de açúcar 390 g`,
    preco, categoria: 'Geleias', unidade: 'Unidade', tipo: 'outro', pesoG: 390,
    caixaP: null, caixaG: 12, ativo: true, descricao: '',
  });
}
export const modeloSchema=z.object({id:z.string().min(1).max(80),nome:z.string().trim().min(2).max(120),
  // Modelo de amostra: o pedido montado com ele nasce marcado como amostra e não soma nas vendas. Sem a marca, vale o nome ("Amostra ...").
  amostra:z.boolean().optional(),
  itens:z.array(z.object({codigo:z.string().max(30),quantidade:z.number().int().min(1).max(1000)})).min(1).max(100)});
export type Modelo=z.infer<typeof modeloSchema>;
/** Modelo de amostra: marca explícita da configuração ou, sem ela, nome começando por "Amostra" (ex.: "Amostra Dist."). */
export function modeloAmostra(m:Pick<Modelo,'nome'|'amostra'>){return m.amostra??/^\s*amostras?\b/i.test(m.nome);}
const quantidades=[[2,2,1,2,2,2,2,2,2,1,1,2],[4,4,2,4,4,3,5,3,3,2,2,4],[6,6,4,6,6,6,6,6,5,5,5,5]];
export const MODELOS:Modelo[]=['Compacto','Inicial','Completo'].map((nome,i)=>({id:nome.toLowerCase(),nome:`PDV ${nome}`,itens:iniciais.map(([codigo],j)=>({codigo,quantidade:quantidades[i]?.[j]??1}))}));
export const descontoSchema=z.object({modo:z.enum(['percentual','fixo']),valor:inteiro}).superRefine((d,c)=>{if(d.modo==='percentual'&&d.valor>10000)c.addIssue({code:'custom',message:'Desconto máximo: 100%.'});});
export type Desconto=z.infer<typeof descontoSchema>;
export const SEM_DESCONTO:Desconto={modo:'percentual',valor:0};
export const itemSchema=z.object({id:z.string().min(1).max(80),codigo:z.string().max(83),nome:z.string().min(1).max(200),unidade:z.string().max(80),tipo:z.enum(['display','misturinha','outro']),quantidade:z.number().int().min(1).max(1000),precoOriginal:inteiro,precoNegociado:inteiro,desconto:descontoSchema,brinde:z.boolean(),custoInterno:inteiro.nullable(),pesoG:inteiro.nullable(),envioSeparado:z.boolean().optional(),
  // Como o vendedor lançou o item (só exibição): N caixas P/G do produto. A quantidade em unidades de venda continua a fonte da verdade.
  embalagem:z.object({tipo:z.enum(['P','G']),caixas:z.number().int().min(1).max(1000)}).optional()});
export type ItemPedido=z.infer<typeof itemSchema>;
/** Origem explícita: externo manual (sem código) ou reutilizável marcado; nunca nome/peso. */
export function ehEnvioSeparado<T extends Pick<ItemPedido,'brinde'|'codigo'|'envioSeparado'>>(i:T){return i.brinde&&(i.codigo===''||(i.codigo.startsWith('BR:')&&i.envioSeparado===true));}
export const CAIXAS={P:{nome:'Caixa P',dimensoes:[23,16,17],displays:4,misturinhas:10,geleias:0},G:{nome:'Caixa G',dimensoes:[24,24,18],displays:8,misturinhas:16,geleias:0},GEL:{nome:'GELEIAS',dimensoes:[36,27,15],displays:0,misturinhas:0,geleias:12}} as const;
/** Geleias são itens "outro" do catálogo de geleias; só elas usam a caixa exclusiva GEL. */
export function ehGeleia(i:Pick<ItemPedido,'tipo'|'nome'|'brinde'>){return i.tipo==='outro'&&!i.brinde&&/^geleia\b/i.test(i.nome.trim());}
/** Temperinhos são itens "outro" do catálogo de temperinhos; só usam caixa cadastrada com capacidade de temperinhos. */
export function ehTemperinho(i:Pick<ItemPedido,'tipo'|'nome'|'brinde'>){return i.tipo==='outro'&&!i.brinde&&/^temperinhos?\b/i.test(i.nome.trim());}
type CaixaCapacidade={nome:string;dimensoes:readonly number[];displays:number;misturinhas:number;geleias?:number|undefined;temperinhos?:number|undefined};
/** Fotografia da caixa gravada no volume; ordem de chaves fixa porque o servidor compara por JSON. */
export function tipoDaCaixa(c:CaixaCapacidade):NonNullable<Volume['tipoCaixa']>{return {nome:c.nome,dimensoes:[...c.dimensoes] as [number,number,number],displays:c.displays,misturinhas:c.misturinhas,...(c.geleias?{geleias:c.geleias}:{}),...(c.temperinhos?{temperinhos:c.temperinhos}:{})};}
export const volumeSchema=z.object({id:z.string().min(1).max(80),caixa:z.string().regex(/^[A-Z0-9]{1,4}$/),tipoCaixa:z.object({nome:z.string().max(60),dimensoes:z.tuple([z.number().int().min(1).max(200),z.number().int().min(1).max(200),z.number().int().min(1).max(200)]),displays:inteiro,misturinhas:inteiro,geleias:inteiro.optional(),temperinhos:inteiro.optional()}).optional(),conteudo:z.array(z.object({itemId:z.string(),quantidade:z.number().int().min(1).max(1000)})).max(100),pesoAjustadoG:inteiro.nullable(),confirmado:z.boolean()});
export type Volume=z.infer<typeof volumeSchema>;
/** Remove só envios separados; volumes mistos mantêm os itens comuns e exigem nova conferência. */
export function volumesRemessaPrincipal(itens:ItemPedido[],volumes:Volume[]){
 const separados=new Set(itens.filter(ehEnvioSeparado).map(i=>i.id));let alterado=false;
 const resultado=volumes.flatMap(v=>{
  const conteudo=v.conteudo.filter(c=>!separados.has(c.itemId));
  if(conteudo.length===v.conteudo.length)return [v];
  alterado=true;
  if(!conteudo.length)return [];
  return [{...v,conteudo,pesoAjustadoG:null,confirmado:false}];
 });
 return alterado?resultado:volumes;
}
export function itensRemessaPrincipal(itens:ItemPedido[]){return itens.filter(i=>!ehEnvioSeparado(i));}
export function temRemessaPrincipal(p:Pedido){return p.itens.some(i=>!ehEnvioSeparado(i));}
export function normalizarRemessaPrincipal(p:Pedido):Pedido{const principal=temRemessaPrincipal(p),volumes=volumesRemessaPrincipal(p.itens,p.volumes);if(volumes===p.volumes&&(principal||p.cotacaoId===null))return p;return {...p,volumes,...(!principal?{cotacaoId:null}:{})};}
export const cotacaoSchema=z.object({id:z.string().min(1).max(80),modalidade:z.string().trim().min(1).max(100),prazo:z.string().trim().min(1).max(100),modo:z.enum(['remessa','volumes']),valor:inteiro,valoresVolumes:z.record(z.string(),inteiro),assinatura:z.string(),registradaEm:z.string().datetime(),oficial:z.literal(true),provedor:z.enum(['jadlog','frenet']).optional(),comprovante:z.string().max(160).optional(),prazoDias:z.number().int().min(0).max(365).optional(),transportadora:z.string().min(1).max(80).optional(),servicoCodigo:z.string().min(1).max(80).optional(),postagem:z.object({tipo:z.enum(['postagem','coleta']),descricao:z.string().trim().min(3).max(300),origemCep:z.string().regex(/^\d{8}$/),confirmadaPor:z.string().min(1).max(80).optional(),confirmadaEm:z.string().datetime().optional()}).optional()});
export type Cotacao=z.infer<typeof cotacaoSchema>;
export const STATUS={rascunho:'Rascunho',aguardando_pagamento:'Aguardando pagamento',confirmado:'Confirmado',faturado:'Faturado',enviado:'Enviado',entregue:'Entregue',cancelado:'Cancelado'};
export type StatusPedido=keyof typeof STATUS;
/** Atalhos de prazo do boleto; qualquer prazo inteiro de 1 a DIA_BOLETO_MAXIMO dias também vale. */
export const PRAZOS_BOLETO=[14,21,28,35,42] as const;
export const DIA_BOLETO_MAXIMO=180;
export const VENCIMENTOS_BOLETO_MAXIMO=6;
const MENSAGEM_DIA_BOLETO=`Prazo do boleto: dias inteiros de 1 a ${DIA_BOLETO_MAXIMO}, sem zeros à esquerda.`;
/** Dias corridos desde o faturamento em texto canônico: "1" a "180" (1-9, 10-99, 100-179, 180). */
export const diaBoletoSchema=z.string().regex(/^(?:[1-9]\d?|1[0-7]\d|180)$/,MENSAGEM_DIA_BOLETO);
export function ordenarDiasBoleto(dias:string[]){return [...dias].sort((a,b)=>Number(a)-Number(b));}
/** De 1 a 6 vencimentos distintos, guardados sempre em ordem crescente de dias. */
export const diasBoletoSchema=z.array(diaBoletoSchema).min(1,'Informe ao menos um vencimento do boleto.').max(VENCIMENTOS_BOLETO_MAXIMO,`O boleto aceita até ${VENCIMENTOS_BOLETO_MAXIMO} vencimentos.`).refine(d=>new Set(d).size===d.length,'Vencimentos repetidos.').overwrite(ordenarDiasBoleto);
/** Converte o prazo digitado ("30", " 030 ") no texto canônico; recusa zero, frações e acima de 180. */
export function lerDiaBoleto(texto:string){const t=texto.trim();const n=/^\d{1,3}$/.test(t)?Number(t):NaN;if(!Number.isInteger(n)||n<1||n>DIA_BOLETO_MAXIMO)throw new Error(MENSAGEM_DIA_BOLETO);return String(n);}
export function adicionarDiaBoleto(dias:string[],texto:string){const dia=lerDiaBoleto(texto);if(dias.includes(dia))throw new Error(`O vencimento de ${dia} dias já está na lista.`);if(dias.length>=VENCIMENTOS_BOLETO_MAXIMO)throw new Error(`O boleto aceita até ${VENCIMENTOS_BOLETO_MAXIMO} vencimentos.`);return ordenarDiasBoleto([...dias,dia]);}
export function removerDiaBoleto(dias:string[],dia:string){const resto=dias.filter(d=>d!==dia);if(!resto.length)throw new Error('Mantenha ao menos um vencimento do boleto.');return resto;}
/** Cartão de 1x a 3x sem juros: a MiMo absorve a taxa da maquininha; de 4x a 12x a taxa segue repassada ao cliente (decisão de 03/12/2026). */
export const PARCELAS_SEM_JUROS=3;
/** Pix tem 5% de desconto permanente e automático (decisão de 03/12/2026; deixou de ser campanha de dezembro). */
export const DESCONTO_PIX_BPS=500;
/** Cliente com inscrição SUFRAMA: 7% (ICMS) sobre os produtos após os descontos dos itens e antes do desconto geral/Pix; frete fora (decisão de 07/12/2026). */
export const DESCONTO_SUFRAMA_BPS=700;
/** O percentual fica gravado no pedido para que uma mudança futura da regra não altere valores salvos. */
export const suframaSchema=z.object({inscricao:z.string().regex(/^\d{0,9}$/,'Inscrição SUFRAMA: só números, até 9 dígitos.'),bps:z.literal(DESCONTO_SUFRAMA_BPS),
  // PDF do comprovante no armazenamento privado, guardado por cliente (mimo-suframa.functions.ts).
  comprovante:z.object({id:z.string().uuid(),nome:z.string().min(1).max(160)}).optional()});
export type Suframa=z.infer<typeof suframaSchema>;
export const pagamentoSchema=z.object({forma:z.enum(['pix','cartao','boleto']),parcelas:z.number().int().min(1).max(12),
  // Taxa da maquininha para as parcelas escolhidas (configuração do Tira-pedido). É repassada ao cliente, salvo no "sem juros".
  taxaBps:z.number().int().min(0).max(9999),diasBoleto:diasBoletoSchema,
  // Marca gravada ao criar o pedido ou escolher a forma/parcelas: cartão em até N parcelas sem juros. Pedidos sem a marca
  // (anteriores a 03/12/2026) seguem repassando a taxa em todas as parcelas, para que nenhum valor salvo mude.
  semJurosAte:z.number().int().min(1).max(12).optional(),
  // Entrada paga antes do faturamento (Pix ou cartão); só vale no boleto, e os boletos cobram o saldo.
  entrada:inteiro.optional(),faturadoEm:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const d=new Date(`${v}T12:00:00Z`);return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v;},'Data de faturamento inválida.').nullable()});
/** Dados do cliente para a nota fiscal; texto livre (CNPJ sem máscara ou CPF também cabem). */
export const LIMITES_FATURAMENTO={razaoSocial:200,cnpj:30,inscricaoEstadual:40,email:254,telefone:40} as const;
const textoFaturamento=(max:number)=>z.string().trim().max(max).default('');
export const faturamentoSchema=z.object({razaoSocial:textoFaturamento(LIMITES_FATURAMENTO.razaoSocial),cnpj:textoFaturamento(LIMITES_FATURAMENTO.cnpj),inscricaoEstadual:textoFaturamento(LIMITES_FATURAMENTO.inscricaoEstadual),email:textoFaturamento(LIMITES_FATURAMENTO.email),telefone:textoFaturamento(LIMITES_FATURAMENTO.telefone)});
export type Faturamento=z.infer<typeof faturamentoSchema>;
export function novoFaturamento():Faturamento{return {razaoSocial:'',cnpj:'',inscricaoEstadual:'',email:'',telefone:''};}
/** Ordem e rótulos únicos para editor, proposta e comparação de versões. */
export const CAMPOS_FATURAMENTO:ReadonlyArray<{campo:keyof Faturamento;rotulo:string}>=[{campo:'razaoSocial',rotulo:'Razão social'},{campo:'cnpj',rotulo:'CNPJ ou CPF'},{campo:'inscricaoEstadual',rotulo:'Inscrição estadual'},{campo:'email',rotulo:'E-mail de faturamento'},{campo:'telefone',rotulo:'Telefone de faturamento'}];
/** Aprovação de crédito gravada só pelo servidor; vale enquanto a assinatura das condições aprovadas não muda. */
export const aprovacaoCreditoSchema=z.object({tipo:z.enum(['financeiro','excecao']),usuarioId:z.string().uuid(),em:z.string().datetime({offset:true}),motivo:z.string().trim().max(1000),assinatura:z.string().max(20000)});
export type AprovacaoCredito=z.infer<typeof aprovacaoCreditoSchema>;
export function camposFaturamentoPreenchidos(f:Faturamento){return CAMPOS_FATURAMENTO.map(({campo,rotulo})=>({campo,rotulo,valor:f[campo].trim()})).filter(c=>c.valor);}
export const pedidoSchema=z.object({
  leadId:z.string().uuid().nullable(),cliente:z.string().max(200),responsavelId:z.string().uuid().nullable(),
  canalVenda:z.enum(['venda_direta','venda_indireta','tele_vendas','ecommerce','mercado_livre','tiktok','amazon','sem_canal']).default('sem_canal'),
  // Canal e tabela de preços próprios (23/12/2026). Ausente = Tele vendas com a tabela normal. Fica fora de canalVenda porque o
  // SQL opcional mimo-vendas-por-canal.sql recusa valores novos naquele campo.
  tabela:z.enum(['distribuidor_regional']).optional(),
  // Responsável próprio do pedido (definido pela gestão); vazio = responsável do cliente, que o banco grava em responsavelId.
  responsavelPedidoId:z.string().uuid().nullable().optional(),
  itens:z.array(itemSchema).max(100),descontoGeral:descontoSchema,
  // O desconto geral atual é o 5% do Pix aplicado automaticamente; sai sozinho ao trocar de forma. Desconto digitado não tem a marca.
  descontoPixAutomatico:z.boolean().optional(),
  // Presente = vendedor marcou "Cliente SUFRAMA".
  suframa:suframaSchema.optional(),volumes:z.array(volumeSchema).max(300),
  origemCep:z.string().regex(/^\d{8}$/),destinoCep:z.string().regex(/^(\d{8})?$/),endereco:z.string().max(1000),
  declarado:inteiro,declaradoProvisorio:z.boolean(),cotacoes:z.array(cotacaoSchema).max(30),cotacaoId:z.string().nullable(),fretePagador:z.enum(['mimo','cliente']).nullable(),
  // Frete do cliente já recebido antes (PIX): segue no total do pedido, mas fica fora das parcelas de boleto ou cartão.
  fretePagoAntecipado:z.boolean().optional(),
  pagamento:pagamentoSchema,faturamento:faturamentoSchema.default(novoFaturamento),
  // Política de crédito: aprovação do Financeiro ou exceção da Diretoria (nunca vem do navegador).
  credito:aprovacaoCreditoSchema.nullable().optional(),
  // Pedido de amostra (decisão de 04/12/2026): marcado ao montar com um modelo de amostra ou à mão; fica fora de todas as somas de vendas.
  amostra:z.boolean().optional(),observacoes:z.string().max(10000),status:z.enum(['rascunho','aguardando_pagamento','confirmado','faturado','enviado','entregue','cancelado']),
}).superRefine((p,c)=>{if(new Set(p.itens.map(i=>i.id)).size!==p.itens.length)c.addIssue({code:'custom',message:'Itens repetidos.'});if(new Set(p.volumes.map(v=>v.id)).size!==p.volumes.length)c.addIssue({code:'custom',message:'Volumes repetidos.'});});
export type Pedido=z.infer<typeof pedidoSchema>;
/** Pedido mínimo da tabela Distribuidor Regional: produtos já com o desconto dos itens, antes de SUFRAMA, Pix e frete. */
export const PEDIDO_MINIMO_DISTRIBUIDOR=500_000;
/** Catálogo com os preços da tabela do pedido; na de Distribuidor Regional só ficam ativos os produtos com preço próprio. */
export function catalogoDaTabela(catalogo:Produto[],tabela:Pedido['tabela']):Produto[]{return tabela?catalogo.map(p=>p.precoDistribuidor==null?{...p,ativo:false}:{...p,preco:p.precoDistribuidor}):catalogo;}
/** Itens com o preço da nova tabela (o negociado volta ao preço cheio). Produto fora da tabela impede a troca. */
export function trocarTabela(p:Pedido,tabela:Pedido['tabela'],catalogo:Produto[]):Pick<Pedido,'tabela'|'itens'>{
  const precos=catalogoDaTabela(catalogo,tabela);
  if(tabela&&!precos.some(x=>x.ativo))throw new Error('A tabela Distribuidor Regional ainda não tem preços. Cadastre em Produtos.');
  return {tabela,itens:p.itens.map(i=>{if(!i.codigo||i.codigo.startsWith('BR:'))return i;const x=precos.find(x=>x.codigo===i.codigo&&x.ativo);if(!x||x.preco===null)throw new Error(`${i.nome} não tem preço nesta tabela. Retire o item antes de trocar.`);return {...i,precoOriginal:x.preco,precoNegociado:x.preco};})};
}
/** Conta nas vendas? Recebe documento.amostra ou o campo lido do banco (documento->>amostra chega como texto "true"). */
export function contaNasVendas(amostra:unknown){return amostra!==true&&amostra!=='true';}
/** Quem responde pelo pedido: o responsável próprio, se a gestão definiu, senão o do cliente. */
export function responsavelDoPedido(p:{responsavelId:string|null;responsavelPedidoId?:string|null|undefined}){return p.responsavelPedidoId??p.responsavelId;}
export type Recebimento={confirmadoEm:string;usuarioId:string;valor:number}|null;
export type PedidoSalvo={id:string;numero:number;versao:number;empresa_id:string;lead_id:string;documento:Pedido;pix:Recebimento;recebimentos:Recebimento[];created_at:string;updated_at:string;total:number;produtos:number;frete:number;status:StatusPedido};
/** Esqueleto neutro do documento (sem desconto e sem condição de pagamento vigente); base de cálculos e testes. */
// Mesmo endereço de remetente cadastrado na Frenet (São Bernardo do Campo/SP); o estoque no Omie segue no local "EXPEDIÇÃO BMK - SÃO PAULO".
export const ORIGEM_CEP_MIMO='09751251';
export function novoPedido():Pedido{return {leadId:null,cliente:'',responsavelId:null,canalVenda:'sem_canal',itens:[],descontoGeral:{...SEM_DESCONTO},volumes:[],origemCep:ORIGEM_CEP_MIMO,destinoCep:'',endereco:'',declarado:0,declaradoProvisorio:true,cotacoes:[],cotacaoId:null,fretePagador:null,pagamento:{forma:'pix',parcelas:1,taxaBps:313,diasBoleto:['14'],faturadoEm:null},faturamento:novoFaturamento(),observacoes:'',status:'rascunho'};}
/** Pedido novo do Tira-pedido (decisão de 03/12/2026): nasce no Pix já com os 5% automáticos e com a regra de cartão
 * sem juros até 3x gravada, para valer se o vendedor trocar a forma de pagamento. */
export function novoPedidoComercial():Pedido{const p=novoPedido();return aplicarDescontoPix({...p,pagamento:{...p.pagamento,semJurosAte:PARCELAS_SEM_JUROS}});}
export function dinheiro(v:number){return (v/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});}
/** Reais digitados → centavos. Aceita "1191", "1191,5", "1.191", "1.191,50", "1191.50" e "R$ 1.191,00":
 * com vírgula, os pontos são de milhar; sem vírgula, ponto seguido de exatamente 3 dígitos em grupos ("1.191") é milhar. */
export function centavos(v:string){const s=v.trim().replace(/^R\$\s*/i,'').replace(/\s/g,'');let inteiro:string,fracao='';
  if(/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{0,2}$/.test(s)||/^\d{1,3}(?:\.\d{3})+$/.test(s))[inteiro,fracao='']=s.replace(/\./g,'').split(',');
  else if(/^\d+(?:[.,]\d{0,2})?$/.test(s))[inteiro,fracao='']=s.replace(',','.').split('.');
  else throw new Error('Informe um valor como 1.191 ou 1.191,50 (até duas casas decimais).');
  const n=Number(inteiro)*100+Number(fracao.padEnd(2,'0'));if(!Number.isSafeInteger(n)||n>100_000_000)throw new Error('Valor inválido.');return n;}
export function descontar(valor:number,d:Desconto){const desconto=d.modo==='fixo'?d.valor:Math.round(valor*d.valor/10000);if(desconto>valor)throw new Error('Desconto excede o valor do produto.');return valor-desconto;}
export function taxaCartao(parcelas:number){if(!Number.isInteger(parcelas)||parcelas<1||parcelas>12)throw new Error('Cartão permite 1 a 12 parcelas.');return parcelas===1?313:parcelas<=6?368:589;}
/** Cartão sem juros: só com a marca gravada no pedido e parcelas dentro dela. A taxa da maquininha vira custo da MiMo. */
export function cartaoSemJuros(pg:Pick<Pedido['pagamento'],'forma'|'parcelas'|'semJurosAte'>){return pg.forma==='cartao'&&pg.semJurosAte!==undefined&&pg.parcelas<=pg.semJurosAte;}
function descontarSuframa(p:Pedido,valor:number){return p.suframa?descontar(valor,{modo:'percentual',valor:p.suframa.bps}):valor;}
function somaItens(p:Pedido){return p.itens.reduce((s,i)=>s+(i.brinde?0:descontar(i.precoNegociado*i.quantidade,i.desconto)),0);}
function abaixoDoMinimoDistribuidor(p:Pedido){if(!p.tabela||p.amostra)return false;try{return somaItens(p)<PEDIDO_MINIMO_DISTRIBUIDOR;}catch{return false;}}
/** Produtos após descontos dos itens e SUFRAMA, antes do desconto geral (base do desconto do Pix). */
function baseDescontoGeral(p:Pedido){try{return descontarSuframa(p,somaItens(p));}catch{return 0;}}
/** O desconto geral já é igual ou maior que os 5% do Pix. */
export function cobreDescontoPix(p:Pedido){const d=p.descontoGeral;return d.modo==='percentual'?d.valor>=DESCONTO_PIX_BPS:d.valor>0&&d.valor>=Math.round(baseDescontoGeral(p)*DESCONTO_PIX_BPS/10000);}
/** Aplica os 5% do Pix como desconto geral marcado como automático, salvo desconto geral igual ou maior já existente. */
export function aplicarDescontoPix(p:Pedido):Pedido{return cobreDescontoPix(p)?p:{...p,descontoGeral:{modo:'percentual',valor:DESCONTO_PIX_BPS},descontoPixAutomatico:true};}
/** Retira o desconto do Pix só se foi aplicado automaticamente; desconto digitado pelo vendedor fica. */
export function removerDescontoPixAutomatico(p:Pedido):Pedido{if(!p.descontoPixAutomatico)return p;const {descontoPixAutomatico:_,...resto}=p;void _;return {...resto,descontoGeral:{...SEM_DESCONTO}};}
/** Nova forma de pagamento: grava a regra de cartão sem juros vigente e liga ou desliga o desconto automático do Pix. */
export function trocarFormaPagamento(p:Pedido,forma:Pedido['pagamento']['forma'],taxas:readonly number[]):Pedido{
  const proximo:Pedido={...p,pagamento:{...p.pagamento,forma,taxaBps:taxas[p.pagamento.parcelas-1]??taxaCartao(p.pagamento.parcelas),semJurosAte:PARCELAS_SEM_JUROS}};
  return forma==='pix'?aplicarDescontoPix(proximo):removerDescontoPixAutomatico(proximo);
}
/** Novo parcelamento do cartão, já na regra vigente (1x a 3x sem juros; 4x+ com a taxa repassada). */
export function trocarParcelasCartao(p:Pedido,parcelas:number,taxas:readonly number[]):Pedido{return {...p,pagamento:{...p.pagamento,parcelas,taxaBps:taxas[parcelas-1]??taxaCartao(parcelas),semJurosAte:PARCELAS_SEM_JUROS}};}
export function dividirParcelas(total:number,n:number){if(!Number.isSafeInteger(total)||total<0||!Number.isInteger(n)||n<1||n>12)throw new Error('Parcelamento inválido.');const base=Math.floor(total/n),resto=total%n;return Array.from({length:n},(_,i)=>base+(i<resto?1:0));}
export function vencimentosBoleto(total:number,dias:string[],data:string|null){const parcelas=dividirParcelas(total,dias.length);return dias.map((dia,i)=>{if(!diaBoletoSchema.safeParse(dia).success)throw new Error('Prazo de boleto inválido.');let vencimento:string|null=null;if(data){const d=new Date(`${data}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+Number(dia));vencimento=d.toISOString().slice(0,10);}return {dias:Number(dia),valor:parcelas[i]??0,vencimento};});}
export function valorCotacao(c:Cotacao,volumes:Volume[]){if(c.modo==='remessa')return c.valor;if(Object.keys(c.valoresVolumes).length!==volumes.length||volumes.some(v=>c.valoresVolumes[v.id]===undefined))throw new Error('Informe o frete de todos os volumes.');return volumes.reduce((s,v)=>s+(c.valoresVolumes[v.id]??0),0);}
export function calcularPedido(p:Pedido){
  const original=p.itens.reduce((s,i)=>s+(i.brinde?0:i.precoOriginal*i.quantidade),0);
  const negociado=p.itens.reduce((s,i)=>s+(i.brinde?0:i.precoNegociado*i.quantidade),0);
  const aposIndividual=somaItens(p);
  // Ordem (07/12/2026): primeiro SUFRAMA, depois o desconto geral (Pix).
  const aposSuframa=descontarSuframa(p,aposIndividual);const descontoSuframa=aposIndividual-aposSuframa;
  const produtos=descontar(aposSuframa,p.descontoGeral);
  const volumes=volumesRemessaPrincipal(p.itens,p.volumes);
  const c=temRemessaPrincipal(p)?p.cotacoes.find(c=>c.id===p.cotacaoId&&c.assinatura===assinaturaFrete(p)):undefined;const frete=c?valorCotacao(c,volumes):0;
  const freteCliente=p.fretePagador==='cliente'?frete:0;
  // Sem juros (1x a 3x com a marca semJurosAte): o cliente não paga a taxa e brutoProdutos fica igual aos produtos.
  const cartao=p.pagamento.forma==='cartao';const semJuros=cartaoSemJuros(p.pagamento);const taxaRepassada=cartao&&!semJuros?p.pagamento.taxaBps:0;
  const brutoProdutos=cartao?Math.ceil(produtos*10000/(10000-taxaRepassada)):produtos;
  const total=brutoProdutos+freteCliente;
  // No PIX o pedido inteiro já é antecipado; a marcação só muda boleto e cartão.
  const freteAntecipado=p.fretePagoAntecipado&&p.pagamento.forma!=='pix'?freteCliente:0;
  const restante=total-freteAntecipado;const entradaInformada=p.pagamento.forma==='boleto'?p.pagamento.entrada??0:0;
  if(entradaInformada>=restante&&entradaInformada>0)throw new Error('A entrada precisa ser menor que o valor a cobrar no boleto.');
  // tarifa: o que a maquininha cobra sobre o valor passado no cartão (taxa real, mesmo no sem juros).
  // absorvido: parte dessa tarifa que fica com a MiMo. Com repasse, é só a taxa sobre o frete; no sem juros, a tarifa inteira.
  const entrada=entradaInformada;const aCobrar=restante-entrada;const tarifa=cartao?Math.round(aCobrar*p.pagamento.taxaBps/10000):0;
  const absorvido=cartao?Math.max(0,produtos+freteCliente-(total-tarifa)):0;
  const parcelas=p.pagamento.forma==='boleto'?dividirParcelas(aCobrar,p.pagamento.diasBoleto.length):dividirParcelas(aCobrar,cartao?p.pagamento.parcelas:1);
  if(!Number.isSafeInteger(total)||total>100_000_000)throw new Error('Total fora do limite permitido.');
  return {original,negociado,aposIndividual,produtos,frete,freteCliente,freteAntecipado,entrada,aCobrar,brutoProdutos,total,tarifa,absorvido,semJuros,parcelas,descontos:negociado-produtos,descontoSuframa,bonificacoes:p.itens.reduce((s,i)=>s+(i.brinde?i.precoOriginal*i.quantidade:0),0)};
}
export function itemDeProduto(p:Produto,quantidade=1,brinde=false):ItemPedido{if(produtoSemEstoque(p))throw new Error(`${p.nome} está sem estoque.`);if(!p.ativo||p.preco===null||p.pesoG===null||!p.unidade)throw new Error('Produto sem dados comerciais confirmados.');return {id:crypto.randomUUID(),codigo:p.codigo,nome:p.nome,unidade:p.unidade,tipo:p.tipo,quantidade,precoOriginal:p.preco,precoNegociado:p.preco,desconto:{...SEM_DESCONTO},brinde,custoInterno:null,pesoG:p.pesoG};}
/** Itens do modelo; produtos sem estoque ficam de fora (veja produtosSemEstoqueDoModelo). */
export function carregarModelo(m:Modelo,catalogo:Produto[]){return m.itens.flatMap(i=>{const p=catalogo.find(p=>p.codigo===i.codigo);if(!p)throw new Error(`Produto ${i.codigo} indisponível.`);return produtoSemEstoque(p)?[]:[itemDeProduto(p,i.quantidade)];});}
export function produtosSemEstoqueDoModelo(m:Modelo,catalogo:Produto[]){return m.itens.flatMap(i=>{const p=catalogo.find(p=>p.codigo===i.codigo);return p&&produtoSemEstoque(p)?[p.nome]:[];});}
export function avaliarVolume(v:Volume,itens:ItemPedido[]){
  let displays=0,misturinhas=0,geleias=0,temperinhos=0,outros=0,peso=0,desconhecido=false;
  for(const c of v.conteudo){const i=itens.find(i=>i.id===c.itemId);if(!i)throw new Error('Item não encontrado no volume.');if(ehEnvioSeparado(i))continue;if(i.tipo==='display')displays+=c.quantidade;else if(i.tipo==='misturinha')misturinhas+=c.quantidade;else if(ehGeleia(i))geleias+=c.quantidade;else if(ehTemperinho(i))temperinhos+=c.quantidade;else outros+=c.quantidade;if(i.pesoG===null)desconhecido=true;else peso+=i.pesoG*c.quantidade;}
  const caixa=caixaDoVolume(v);
  const capGeleias=caixa.geleias??0,capTemperinhos=caixa.temperinhos??0;
  const comprovado=outros===0&&((geleias>0&&displays===0&&misturinhas===0&&temperinhos===0&&geleias<=capGeleias)||(temperinhos>0&&displays===0&&misturinhas===0&&geleias===0&&temperinhos<=capTemperinhos)||geleias===0&&temperinhos===0&&((misturinhas===0&&displays<=caixa.displays)||(displays===0&&misturinhas<=caixa.misturinhas)||(v.caixa==='P'&&JSON.stringify(caixa.dimensoes)===JSON.stringify(CAIXAS.P.dimensoes)&&caixa.displays===4&&caixa.misturinhas===10&&displays<=2&&misturinhas<=6)));
  return {comprovado,pesoProdutosG:desconhecido?null:peso,pesoCotacaoG:v.pesoAjustadoG??(desconhecido?null:peso),displays,misturinhas,geleias,temperinhos,outros};
}
export function conferirDistribuicao(itens:ItemPedido[],volumes:Volume[]){const mapa=new Map<string,number>();for(const v of volumesRemessaPrincipal(itens,volumes))for(const c of v.conteudo){if(!itens.some(i=>i.id===c.itemId))return false;mapa.set(c.itemId,(mapa.get(c.itemId)??0)+c.quantidade);}return itensRemessaPrincipal(itens).every(i=>mapa.get(i.id)===i.quantidade);}
// Dynamic programming uses only proved homogeneous capacities and P 2+6.
// It minimizes box count, then volume; unknown gifts get unverified manual volumes.
export function sugerirCaixas(itens:ItemPedido[],caixas:ReadonlyArray<CaixaCapacidade&{id:string;ativo:boolean}>=[]):Volume[]{
  const principais=itensRemessaPrincipal(itens);
  const d=principais.filter(i=>i.tipo==='display').reduce((s,i)=>s+i.quantidade,0),m=principais.filter(i=>i.tipo==='misturinha').reduce((s,i)=>s+i.quantidade,0);
  if(d>300||m>600)throw new Error('Use distribuição manual para cargas acima de 300 displays ou 600 misturinhas.');
  type Plano={n:number;espaco:number;caixa:'P'|'G';d:number;m:number};const dp:Plano[][]=Array.from({length:d+1},()=>Array<Plano>(m+1));const zero=dp[0];if(zero)zero[0]={n:0,espaco:0,caixa:'P',d:0,m:0};
  const opcoes:Array<{caixa:'P'|'G';d:number;m:number}>=[];
  for(const caixa of ['P','G'] as const){for(let i=1;i<=CAIXAS[caixa].displays;i++)opcoes.push({caixa,d:i,m:0});for(let i=1;i<=CAIXAS[caixa].misturinhas;i++)opcoes.push({caixa,d:0,m:i});}
  for(let a=1;a<=2;a++)for(let b=1;b<=6;b++)opcoes.push({caixa:'P',d:a,m:b});
  for(let a=0;a<=d;a++)for(let b=0;b<=m;b++){if(a===0&&b===0)continue;let melhor:Plano|undefined;for(const o of opcoes){if(o.d>a||o.m>b)continue;const anterior=dp[a-o.d]?.[b-o.m];if(!anterior)continue;const candidato={...o,n:anterior.n+1,espaco:anterior.espaco+(o.caixa==='P'?6256:10368)};if(!melhor||candidato.n<melhor.n||(candidato.n===melhor.n&&candidato.espaco<melhor.espaco))melhor=candidato;}const linha=dp[a];if(linha&&melhor)linha[b]=melhor;}
  const restante=new Map(principais.map(i=>[i.id,i.quantidade]));const volumes:Volume[]=[];
  function retirar(tipo:ItemPedido['tipo'],n:number){const conteudo:Volume['conteudo']=[];for(const i of principais.filter(i=>i.tipo===tipo)){const q=Math.min(n,restante.get(i.id)??0);if(q){conteudo.push({itemId:i.id,quantidade:q});restante.set(i.id,(restante.get(i.id)??0)-q);n-=q;}if(!n)break;}return conteudo;}
  let a=d,b=m;while(a||b){const o=dp[a]?.[b];if(!o)throw new Error('Não foi possível distribuir.');volumes.push({id:crypto.randomUUID(),caixa:o.caixa,conteudo:[...retirar('display',o.d),...retirar('misturinha',o.m)],pesoAjustadoG:null,confirmado:false});a-=o.d;b-=o.m;}
  // Geleias: só caixa GEL, até 12 potes por volume; excedente vira novo volume GEL.
  const fila=principais.filter(ehGeleia).map(i=>({id:i.id,q:i.quantidade}));
  while(fila.some(f=>f.q>0)){let livre=CAIXAS.GEL.geleias;const conteudo:Volume['conteudo']=[];for(const f of fila){const q=Math.min(livre,f.q);if(q){conteudo.push({itemId:f.id,quantidade:q});f.q-=q;livre-=q;}if(!livre)break;}volumes.push({id:crypto.randomUUID(),caixa:'GEL',conteudo,pesoAjustadoG:null,confirmado:false});}
  // Temperinhos: caixa ativa de maior capacidade de temperinhos, sem misturar; sem caixa cadastrada seguem como "outro".
  const tmp=caixas.filter(c=>c.ativo&&(c.temperinhos??0)>0).reduce<(typeof caixas)[number]|undefined>((a,c)=>!a||(c.temperinhos??0)>(a.temperinhos??0)?c:a,undefined);
  const filaT=tmp?principais.filter(ehTemperinho).map(i=>({id:i.id,q:i.quantidade})):[];
  while(tmp&&filaT.some(f=>f.q>0)){let livre=tmp.temperinhos??0;const conteudo:Volume['conteudo']=[];for(const f of filaT){const q=Math.min(livre,f.q);if(q){conteudo.push({itemId:f.id,quantidade:q});f.q-=q;livre-=q;}if(!livre)break;}volumes.push({id:crypto.randomUUID(),caixa:tmp.id,tipoCaixa:tipoDaCaixa(tmp),conteudo,pesoAjustadoG:null,confirmado:false});}
  for(const i of principais.filter(i=>i.tipo==='outro'&&!ehGeleia(i)&&!(tmp&&ehTemperinho(i))))volumes.push({id:crypto.randomUUID(),caixa:'G',conteudo:[{itemId:i.id,quantidade:i.quantidade}],pesoAjustadoG:null,confirmado:false});return volumes;
}
export function moverItem(volumes:Volume[],de:string,para:string,itemId:string,quantidade:number){if(de===para||!Number.isInteger(quantidade)||quantidade<1)throw new Error('Movimentação inválida.');const origem=volumes.find(v=>v.id===de),destino=volumes.find(v=>v.id===para);if(!origem||!destino||(origem.conteudo.find(c=>c.itemId===itemId)?.quantidade??0)<quantidade)throw new Error('Quantidade indisponível.');return volumes.map(v=>{if(v.id!==de&&v.id!==para)return v;const conteudo=v.conteudo.map(c=>({...c}));const c=conteudo.find(c=>c.itemId===itemId);if(v.id===de&&c)c.quantidade-=quantidade;else if(c)c.quantidade+=quantidade;else conteudo.push({itemId,quantidade});return {...v,conteudo:conteudo.filter(c=>c.quantidade>0),confirmado:false,pesoAjustadoG:null};});}
export function assinaturaFrete(p:Pedido){return JSON.stringify({itens:itensRemessaPrincipal(p.itens).map(i=>({id:i.id,quantidade:i.quantidade,pesoG:i.pesoG,tipo:i.tipo,precoOriginal:i.precoOriginal,precoNegociado:i.precoNegociado,brinde:i.brinde,desconto:i.desconto})),descontoGeral:p.descontoGeral,volumes:volumesRemessaPrincipal(p.itens,p.volumes),origem:p.origemCep,destino:p.destinoCep,endereco:p.endereco,declarado:p.declarado,provisorio:p.declaradoProvisorio});}
export function pendenciasPedido(p:Pedido,pix:Recebimento=null){const erros:string[]=[];if(!p.leadId)erros.push('Selecione um lead.');if(!p.itens.length)erros.push('Adicione ao menos um produto ou brinde.');if(abaixoDoMinimoDistribuidor(p))erros.push(`Distribuidor Regional: pedido mínimo de ${dinheiro(PEDIDO_MINIMO_DISTRIBUIDOR)} em produtos.`);if(p.suframa&&!/^\d{8,9}$/.test(p.suframa.inscricao))erros.push('Informe a inscrição SUFRAMA do cliente (8 ou 9 dígitos).');if(!p.destinoCep||!p.endereco.trim())erros.push('Informe CEP e endereço de destino.');if(temRemessaPrincipal(p)){const volumes=volumesRemessaPrincipal(p.itens,p.volumes);if(!p.fretePagador)erros.push('Defina quem paga o frete.');if(!conferirDistribuicao(p.itens,volumes)||!volumes.length)erros.push('Distribua todos os itens nas caixas.');if(volumes.some(v=>!v.confirmado||avaliarVolume(v,p.itens).pesoCotacaoG===null||!v.conteudo.length))erros.push('Confirme os volumes e seus pesos.');const c=p.cotacoes.find(c=>c.id===p.cotacaoId);if(!c||c.assinatura!==assinaturaFrete(p))erros.push('Registre e selecione uma cotação atual.');}if(['faturado','enviado','entregue'].includes(p.status)){if(p.pagamento.forma==='pix'&&!pix)erros.push('Confirme o recebimento PIX antes de faturar ou enviar.');if(!p.pagamento.faturadoEm)erros.push('Registre a data de faturamento.');}return erros;}
export function validarSalvar(p:Pedido,pix:Recebimento=null){pedidoSchema.parse(p);calcularPedido(p);if(!p.leadId||!p.itens.length)throw new Error('Selecione um lead e adicione itens.');if(p.status!=='rascunho'&&p.status!=='cancelado'){const e=pendenciasPedido(p,pix);if(e.length)throw new Error(e[0]);}return p;}
export function indicadoresPedidos(pedidos:PedidoSalvo[]){const ativos=pedidos.filter(p=>p.status!=='cancelado');// Amostras ficam fora das vendas (pedidos e receita); fretes, recebimentos e bonificações seguem contando.
const vendas=ativos.filter(p=>contaNasVendas(p.documento.amostra));return {confirmados:vendas.filter(p=>['confirmado','faturado','enviado','entregue'].includes(p.status)).length,faturados:vendas.filter(p=>['faturado','enviado','entregue'].includes(p.status)).length,receitaCobrada:vendas.filter(p=>['confirmado','faturado','enviado','entregue'].includes(p.status)).reduce((s,p)=>s+p.total,0),recebidos:ativos.reduce((s,p)=>s+p.recebimentos.reduce((a,r)=>a+(r?.valor??0),0),0),fretes:ativos.filter(p=>p.status!=='rascunho').reduce((s,p)=>s+p.frete,0),bonificacoes:ativos.filter(p=>p.status!=='rascunho').reduce((s,p)=>s+calcularPedido(p.documento).bonificacoes,0)};}
export function podeAcessarPedido(empresaAtiva:boolean,membro:{ativo:boolean;papel:string;usuarioId:string;empresaId:string}|null,pedido:{empresaId:string;responsavelId:string|null}){return !!(empresaAtiva&&membro?.ativo&&membro.empresaId===pedido.empresaId&&(['administrador','gestor','administrativo'].includes(membro.papel)||(membro.papel==='vendedor'&&membro.usuarioId===pedido.responsavelId)));}
export function caixaDoVolume(v:Volume){ const caixa:CaixaCapacidade|null=v.tipoCaixa??(v.caixa==='P'?CAIXAS.P:v.caixa==='G'?CAIXAS.G:v.caixa==='GEL'?CAIXAS.GEL:null); if(!caixa)throw new Error('Tipo de caixa indisponível.');return caixa;}
