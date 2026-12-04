import { describe, expect, it } from 'vitest';
import { CATALOGO, MODELOS, calcularPedido, carregarModelo, novoPedido, type PedidoSalvo } from '@/lib/mimo-pedido';
import { bloqueioAcao, erroTransicao, erroSalvar, podeEditarPedido, podeCancelar, podeConfirmarRecebimento, restaurarVersao, snapshotCliente, numeroProposta, podeVerProposta, erroCatalogo, intervalo, filtroPedidosSchema, indicadoresTira, buscaSegura, motivoCancelamentoSchema, compararVersoes } from '@/lib/mimo-tira-regras';
const base={...novoPedido(),leadId:'00000000-0000-4000-8000-000000000001',fretePagador:'mimo' as const,pagamento:{...novoPedido().pagamento,faturadoEm:'2026-10-30'}};
describe('Tira-pedido regras definitivas',()=>{
  it('vendedor não fatura, envia nem entrega',()=>{for(const s of ['faturado','enviado','entregue'] as const)expect(erroTransicao('vendedor',s==='faturado'?'confirmado':s==='enviado'?'faturado':'enviado',s,{...base,pagamento:{...base.pagamento,forma:'boleto'}},null)).toMatch(/Somente administrador, gestor ou administrativo/);});
  it.each(['administrador','gestor','administrativo'])('%s fatura, envia, entrega e cancela',papel=>{expect(bloqueioAcao(papel,'confirmado','faturado',true,true,true)).toBeNull();expect(bloqueioAcao(papel,'faturado','enviado',true,true,true)).toBeNull();expect(bloqueioAcao(papel,'enviado','entregue',true,true,true)).toBeNull();expect(podeCancelar(papel,'confirmado')).toBe(true);expect(podeCancelar(papel,'faturado')).toBe(true);});
  it.each(['vendedor','marketing','lider_marketing'])('%s não cancela',papel=>expect(podeCancelar(papel,'confirmado')).toBe(false));
  it('PIX sem confirmação bloqueia faturamento',()=>expect(erroTransicao('gestor','confirmado','faturado',base,null)).toMatch(/PIX/));
  it('entregue não volta a rascunho e cancelado é final',()=>{expect(erroTransicao('administrador','entregue','rascunho',base,null)).toMatch(/Não é permitido/);expect(erroTransicao('administrador','cancelado','confirmado',base,null)).toMatch(/Não é permitido/);});
  it('cancelamento só gestão, com motivo',()=>{expect(podeCancelar('vendedor','confirmado')).toBe(false);expect(podeCancelar('gestor','faturado')).toBe(true);expect(podeCancelar('administrador','enviado')).toBe(false);expect(()=>motivoCancelamentoSchema.parse('x')).toThrow();});
  it('recebimento só administrador/gestor',()=>{expect(podeConfirmarRecebimento('vendedor','confirmado')).toBe(false);expect(podeConfirmarRecebimento('administrativo','confirmado')).toBe(false);expect(podeConfirmarRecebimento('gestor','confirmado')).toBe(true);});
  it('faturado bloqueia edição comercial e restauração para quem não é gestão',()=>{for(const papel of ['vendedor','administrativo']){expect(erroSalvar(papel,'faturado',{...base,status:'faturado'})).toMatch(/bloqueados/);expect(()=>restaurarVersao('faturado',base,papel)).toThrow();}expect(()=>restaurarVersao('faturado',base)).toThrow();});
  it('gestão edita e restaura em qualquer estado, sem mudar o estado (decisão de 04/12/2026)',()=>{for(const papel of ['administrador','gestor'])for(const status of ['faturado','enviado','entregue','cancelado'] as const){expect(podeEditarPedido(papel,status)).toBe(true);expect(erroSalvar(papel,status,{...base,status})).toBeNull();expect(erroSalvar(papel,status,{...base,status:'confirmado'})).toMatch(/mantém o estado/);expect(restaurarVersao(status,base,papel).documento.status).toBe(status);}expect(podeEditarPedido('vendedor','faturado')).toBe(false);expect(podeEditarPedido('vendedor','confirmado')).toBe(true);});
  it('restauração cria documento novo e sinaliza frete',()=>{const r=restaurarVersao('confirmado',{...base,status:'confirmado'});expect(r.documento.status).toBe('rascunho');expect(r.refazerFrete).toBe(true);});
  it('proposta sem custo interno, numerada e com acesso do pedido',()=>{const s=snapshotCliente({...base,itens:[{id:'b',codigo:'',nome:'Brinde',unidade:'Un',tipo:'outro',quantidade:1,precoOriginal:0,precoNegociado:0,desconto:{modo:'percentual',valor:0},brinde:true,custoInterno:500,pesoG:10}]});expect(s.itens[0]?.custoInterno).toBeNull();expect(numeroProposta(12,3,1)).toBe('MIMO-000012-V3-01');expect(podeVerProposta('vendedor','a','b')).toBe(false);expect(podeVerProposta('vendedor','a','a')).toBe(true);});
  it('catálogo não remove produtos e modelos usam os preços atuais',()=>{expect(erroCatalogo(CATALOGO,CATALOGO.slice(1))).toMatch(/desative/);expect(MODELOS.map(m=>calcularPedido({...novoPedido(),itens:carregarModelo(m,CATALOGO)}).total)).toEqual([45706,89965,144610]);expect(CATALOGO.filter(p=>!p.ativo)).toHaveLength(13);});
  it('paginação passa de 1000 registros e busca é neutralizada',()=>{expect(intervalo(filtroPedidosSchema.parse({pagina:41,porPagina:25}))).toEqual({de:1000,ate:1024});expect(buscaSegura('a%,b)')).toBe('a  b');});
  it('indicadores não duplicam edições e excluem cancelados',()=>{const p={id:'1',versao:1,status:'confirmado',total:100,frete:0,recebimentos:[],documento:base} as unknown as PedidoSalvo;const r=indicadoresTira([p,{...p,versao:2,total:150},{...p,id:'2',status:'cancelado'}]);expect(r).toMatchObject({confirmados:1,valorConfirmado:150,cancelados:1});});
  it('comparação de versões aponta mudanças',()=>expect(compararVersoes(base,{...base,fretePagador:'cliente'}).map(d=>d.campo)).toContain('Frete pago por'));
});

import { describe as d2, it as i2, expect as e2 } from 'vitest';
import { erroTransicao as et } from './mimo-tira-regras';
d2('pedido faturado legado', () => {
  i2('não exige cotação atual para enviar', () => {
    const p = { pagamento: { forma: 'boleto', faturadoEm: '2026-11-01' }, itens: [], cotacoes: [], volumes: [] } as never;
    e2(et('gestor', 'faturado', 'enviado', p, null)).toBeNull();
  });
});
