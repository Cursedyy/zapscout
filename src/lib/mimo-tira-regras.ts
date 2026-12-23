import { z } from 'zod';
import { assinaturaFrete, calcularPedido, CAIXAS, catalogoDaTabela, CAMPOS_FATURAMENTO, normalizarRemessaPrincipal, PARCELAS_SEM_JUROS, pendenciasPedido, STATUS, tipoDaCaixa, type Pedido, type PedidoSalvo, type Produto, type Recebimento, type StatusPedido } from '@/lib/mimo-pedido';
import { ABAS_PEDIDOS, type AbaPedidos } from '@/lib/mimo-pedidos-pagamento-frete';
import { conferirEmbalagem, semEmbalagem, textoCaixas } from '@/lib/mimo-pedido-embalagem';

// Pure lifecycle, permission and snapshot rules shared by UI, server functions and tests.
// The prepared SQL repeats the same matrix so the database never relies on the UI.
export type Papel = 'administrador' | 'gestor' | 'vendedor' | 'marketing' | 'lider_marketing' | 'administrativo';
/** Vê custos internos e edita cadastros do Tira-pedido. */
export const GESTAO: readonly Papel[] = ['administrador', 'gestor'];
export const TRANSICOES: Record<StatusPedido, StatusPedido[]> = {
  rascunho: ['aguardando_pagamento', 'confirmado', 'cancelado'],
  aguardando_pagamento: ['rascunho', 'confirmado', 'cancelado'],
  confirmado: ['rascunho', 'aguardando_pagamento', 'faturado', 'cancelado'],
  faturado: ['enviado', 'cancelado'],
  enviado: ['entregue'],
  entregue: [],
  cancelado: [],
};
/** Faturar, enviar, entregar e cancelar: gestão e Administrativo. Recebimentos seguem só com a gestão. */
const MUDA_STATUS: readonly string[] = ['administrador', 'gestor', 'administrativo'];
const STATUS_OPERACIONAIS: readonly StatusPedido[] = ['faturado', 'enviado', 'entregue', 'cancelado'];
export const EDITAVEIS: StatusPedido[] = ['rascunho', 'aguardando_pagamento', 'confirmado'];
export const ehGestao = (papel: string) => (GESTAO as readonly string[]).includes(papel);
/** Tipos de caixa: gestão e Administrativo (pedido do usuário, 23/12/2026). */
export const podeCadastrarCaixa = (papel: string) => ehGestao(papel) || papel === 'administrativo';
export const podeEditarComercial = (status: StatusPedido) => EDITAVEIS.includes(status);
/** Administrador e gestor editam o pedido em qualquer estado, sem mudar o estado (decisão do usuário, 04/12/2026);
 * os demais só nos estados comerciais. O banco repete a regra (mimo-tira-edicao-gestao.sql). */
export const podeEditarPedido = (papel: string, status: StatusPedido) => podeEditarComercial(status) || ehGestao(papel);

function erroPermissaoStatus(papel: string, status: StatusPedido): string | null {
  if (MUDA_STATUS.includes(papel) || !STATUS_OPERACIONAIS.includes(status)) return null;
  return status === 'faturado'
    ? 'Somente administrador, gestor ou administrativo pode faturar.'
    : `Somente administrador, gestor ou administrativo pode marcar ${STATUS[status]}.`;
}

/** A Política de Crédito nunca impede mudar o estado: só é informada (decisão do usuário, 02/12/2026). */
export function erroTransicao(papel: string, de: StatusPedido, para: StatusPedido, pedido: Pedido, pix: Recebimento): string | null {
  if (de === para) return 'O pedido já está neste estado.';
  if (!TRANSICOES[de].includes(para)) return `Não é permitido passar de ${STATUS[de]} para ${STATUS[para]}.`;
  const permissao = erroPermissaoStatus(papel, para);
  if (permissao) return permissao;
  if (para === 'cancelado' || para === 'rascunho') return null;
  if (['faturado', 'enviado', 'entregue'].includes(para)) {
    if (pedido.pagamento.forma === 'pix' && !pix) return 'Confirme o recebimento PIX antes de faturar ou enviar.';
    if (!pedido.pagamento.faturadoEm) return 'Registre a data de faturamento.';
  }
  // Pedido já faturado/enviado não é editável: a remessa foi validada ao faturar e não pode ser recotada.
  if (!EDITAVEIS.includes(de)) return null;
  const pend = pendenciasPedido({ ...pedido, status: para }, pix);
  return pend[0] ?? null;
}
export function opcoesStatus(papel: string, atual: StatusPedido) {
  return TRANSICOES[atual].filter(s => s !== 'cancelado' && !erroPermissaoStatus(papel, s));
}
export function podeCancelar(papel: string, status: StatusPedido) { return !erroPermissaoStatus(papel, 'cancelado') && TRANSICOES[status].includes('cancelado'); }
export const motivoCancelamentoSchema = z.string().trim().min(5, 'Informe o motivo do cancelamento (mínimo 5 caracteres).').max(1000);
export function podeConfirmarRecebimento(papel: string, status: StatusPedido) { return ehGestao(papel) && !['cancelado', 'entregue'].includes(status); }

// Saving commercial content never changes operational state outside the editable states.
export function erroSalvar(papel: string, anterior: StatusPedido | null, novo: Pedido): string | null {
  if (anterior && !podeEditarComercial(anterior)) {
    if (!ehGestao(papel)) return `Pedido ${STATUS[anterior]}: valores comerciais bloqueados.`;
    return novo.status === anterior ? null : `Pedido ${STATUS[anterior]}: a edição mantém o estado; use as ações de status para mudá-lo.`;
  }
  if (!EDITAVEIS.includes(novo.status)) return 'Use as ações de status para faturar, enviar, entregar ou cancelar.';
  if (anterior && anterior !== novo.status && !TRANSICOES[anterior].includes(novo.status)) return 'Mudança de estado não permitida.';
  void papel; return null;
}

export type Diferenca = { campo: string; antes: string; depois: string };
const brl = (v: number) => (v / 100).toFixed(2).replace('.', ',');
export function compararVersoes(a: Pedido, b: Pedido): Diferenca[] {
  const d: Diferenca[] = []; const add = (campo: string, x: unknown, y: unknown) => { const s1 = String(x ?? '—'), s2 = String(y ?? '—'); if (s1 !== s2) d.push({ campo, antes: s1, depois: s2 }); };
  add('Status', STATUS[a.status], STATUS[b.status]); add('Canal', a.tabela ? 'Distribuidor Regional' : 'Tele vendas', b.tabela ? 'Distribuidor Regional' : 'Tele vendas');
  let ta = '—', tb = '—'; try { ta = brl(calcularPedido(a).total); } catch { /* inválido */ } try { tb = brl(calcularPedido(b).total); } catch { /* inválido */ }
  add('Total (R$)', ta, tb); add('Forma de pagamento', a.pagamento.forma, b.pagamento.forma); add('Parcelas', a.pagamento.parcelas, b.pagamento.parcelas);
  add('Cliente',a.cliente,b.cliente); add('CEP destino',a.destinoCep,b.destinoCep); add('Endereço',a.endereco,b.endereco);add('Valor declarado',brl(a.declarado),brl(b.declarado));add('Declarado provisório',a.declaradoProvisorio,b.declaradoProvisorio);add('Taxa cartão',a.pagamento.taxaBps,b.pagamento.taxaBps);add('Faturamento',a.pagamento.faturadoEm,b.pagamento.faturadoEm);add('Vencimentos boleto',a.pagamento.diasBoleto.join(', '),b.pagamento.diasBoleto.join(', '));add('Entrada (R$)',a.pagamento.entrada?brl(a.pagamento.entrada):null,b.pagamento.entrada?brl(b.pagamento.entrada):null);add('Aprovação de crédito',a.credito?`${a.credito.tipo==='excecao'?'Exceção da Diretoria':'Financeiro'} em ${a.credito.em.slice(0,10)}`:null,b.credito?`${b.credito.tipo==='excecao'?'Exceção da Diretoria':'Financeiro'} em ${b.credito.em.slice(0,10)}`:null);add('Observações',a.observacoes,b.observacoes);
  for (const { campo, rotulo } of CAMPOS_FATURAMENTO) add(rotulo, a.faturamento[campo] || null, b.faturamento[campo] || null);
  add('Frete pago por', a.fretePagador, b.fretePagador); add('Frete pago antecipado', a.fretePagoAntecipado ? 'sim' : 'não', b.fretePagoAntecipado ? 'sim' : 'não'); add('Cotação escolhida', a.cotacaoId, b.cotacaoId); add('Comprovante SUFRAMA', a.suframa?.comprovante?.nome, b.suframa?.comprovante?.nome); add('SUFRAMA', a.suframa ? `${a.suframa.bps / 100}% · ${a.suframa.inscricao || 'sem inscrição'}` : null, b.suframa ? `${b.suframa.bps / 100}% · ${b.suframa.inscricao || 'sem inscrição'}` : null); add('Desconto geral', `${a.descontoGeral.modo}:${a.descontoGeral.valor}`, `${b.descontoGeral.modo}:${b.descontoGeral.valor}`);
  const ia = new Map(a.itens.map(i => [i.id, i])), ib = new Map(b.itens.map(i => [i.id, i]));
  for (const [id, i] of ia) { const j = ib.get(id); if (!j) d.push({ campo: `Item ${i.nome}`, antes: `${i.quantidade} un.`, depois: 'removido' }); else { add(`${i.nome} · quantidade`, i.quantidade, j.quantidade);add(`${i.nome} · lançado em`,i.embalagem?textoCaixas(i.embalagem):'unidades',j.embalagem?textoCaixas(j.embalagem):'unidades');add(`${i.nome} · bonificação`,i.brinde,j.brinde);add(`${i.nome} · peso`,i.pesoG,j.pesoG);add(`${i.nome} · preço original`,brl(i.precoOriginal),brl(j.precoOriginal));add(`${i.nome} · custo interno`,i.custoInterno,j.custoInterno); add(`${i.nome} · preço negociado`, brl(i.precoNegociado), brl(j.precoNegociado)); add(`${i.nome} · desconto`, `${i.desconto.modo}:${i.desconto.valor}`, `${j.desconto.modo}:${j.desconto.valor}`); } }
  for (const [id, j] of ib) if (!ia.has(id)) d.push({ campo: `Item ${j.nome}`, antes: 'ausente', depois: `${j.quantidade} un.` });
  for(const v of a.volumes){const j=b.volumes.find(x=>x.id===v.id);add(`Volume ${v.id} · caixa`,v.caixa,j?.caixa);add(`Volume ${v.id} · peso ajustado`,v.pesoAjustadoG,j?.pesoAjustadoG);add(`Volume ${v.id} · conferência`,v.confirmado,j?.confirmado);add(`Volume ${v.id} · distribuição`,v.conteudo.map(x=>`${a.itens.find(i=>i.id===x.itemId)?.nome??'Item'} × ${x.quantidade}`).join('; '),j?.conteudo.map(x=>`${b.itens.find(i=>i.id===x.itemId)?.nome??'Item'} × ${x.quantidade}`).join('; '));}for(const v of b.volumes)if(!a.volumes.some(x=>x.id===v.id))d.push({campo:`Volume · ${v.caixa}`,antes:'ausente',depois:'adicionado'});
  return d;
}
// Restoring builds a new document from an old one, keeping the current state; a stale
// freight quote is detected by signature and must be refreshed before confirming.
export function restaurarVersao(statusAtual: StatusPedido, antigo: Pedido, papel = '') {
  if (!podeEditarPedido(papel, statusAtual)) throw new Error(`Pedido ${STATUS[statusAtual]}: restauração bloqueada.`);
  const documento: Pedido = { ...structuredClone(antigo), status: statusAtual === 'confirmado' ? 'rascunho' : statusAtual };
  calcularPedido(documento);
  const cotacao = documento.cotacoes.find(c => c.id === documento.cotacaoId);
  return { documento, refazerFrete: !cotacao || cotacao.assinatura !== assinaturaFrete(documento) };
}

// Reusable gift catalog; internal cost never reaches client-facing output.
export const brindeSchema = z.object({ id: z.string().min(1).max(80), nome: z.string().trim().min(2).max(200), unidade: z.string().trim().min(1).max(80), pesoG: z.number().int().min(1).max(100_000).nullable(), custoInterno: z.number().int().min(0).max(100_000_000).nullable(), ativo: z.boolean(), envioSeparado: z.boolean().optional() });
export type Brinde = z.infer<typeof brindeSchema>;
export function itemDeBrinde(b: Brinde, quantidade = 1) {
  if (!b.ativo) throw new Error('Brinde inativo.');
  return { id: crypto.randomUUID(), codigo: `BR:${b.id}`, nome: b.nome, unidade: b.unidade, tipo: 'outro' as const, quantidade, precoOriginal: 0, precoNegociado: 0, desconto: { modo: 'percentual' as const, valor: 0 }, brinde: true, custoInterno: b.custoInterno, pesoG: b.pesoG, envioSeparado: b.envioSeparado ?? false };
}
export const caixaTipoSchema = z.object({ id: z.string().regex(/^[A-Z0-9]{1,4}$/), nome: z.string().trim().min(2).max(60), dimensoes: z.tuple([z.number().int().min(1).max(200), z.number().int().min(1).max(200), z.number().int().min(1).max(200)]), displays: z.number().int().min(0).max(100), misturinhas: z.number().int().min(0).max(200), geleias: z.number().int().min(0).max(200).optional(), temperinhos: z.number().int().min(0).max(200).optional(), ativo: z.boolean() });
export type CaixaTipo = z.infer<typeof caixaTipoSchema>;
const padrao = (id: 'P'|'G'|'GEL'): CaixaTipo => ({ id, nome: CAIXAS[id].nome, dimensoes: [...CAIXAS[id].dimensoes] as [number, number, number], displays: CAIXAS[id].displays, misturinhas: CAIXAS[id].misturinhas, ...(CAIXAS[id].geleias ? { geleias: CAIXAS[id].geleias } : {}), ativo: true });
export const CAIXA_GELEIAS: CaixaTipo = padrao('GEL');
export const CAIXAS_PADRAO: CaixaTipo[] = [padrao('P'), padrao('G'), CAIXA_GELEIAS];
/** Disponibiliza GEL em configurações existentes: reaproveita GEL cadastrada (sem duplicar) e preserva as demais caixas. */
export function comCaixaGeleias(caixas: CaixaTipo[]): CaixaTipo[] {
  const gel = caixas.find(c => c.id === 'GEL');
  if (!gel) return [...caixas, { ...CAIXA_GELEIAS }];
  return gel.geleias === undefined ? caixas.map(c => c.id === 'GEL' ? { ...c, geleias: CAIXA_GELEIAS.geleias } : c) : caixas;
}
/** Comparação da caixa sugerida com a cadastrada, incluindo capacidades de geleias e temperinhos. */
export function caixaConfere(c: CaixaTipo, t: { dimensoes: readonly number[]; displays: number; misturinhas: number; geleias?: number | undefined; temperinhos?: number | undefined }) {
  return JSON.stringify(c.dimensoes) === JSON.stringify(t.dimensoes) && c.displays === t.displays && c.misturinhas === t.misturinhas && (c.geleias ?? 0) === (t.geleias ?? 0) && (c.temperinhos ?? 0) === (t.temperinhos ?? 0);
}

export type MudancaPreco = { codigo: string; antes: number | null; depois: number | null };
export function mudancasPreco(antes: Produto[], depois: Produto[]): MudancaPreco[] {
  const m = new Map(antes.map(p => [p.codigo, p.preco]));
  return depois.filter(p => !m.has(p.codigo) || m.get(p.codigo) !== p.preco).map(p => ({ codigo: p.codigo, antes: m.get(p.codigo) ?? null, depois: p.preco }));
}
export function erroCatalogo(antes: Produto[], depois: Produto[]): string | null {
  if (new Set(depois.map(p => p.codigo)).size !== depois.length) return 'Código de produto repetido.';
  const removidos = antes.filter(p => !depois.some(d => d.codigo === p.codigo));
  if (removidos.length) return 'Produtos não são excluídos; desative em vez de remover.';
  return null;
}

// Proposals: numbered per order version, emitted from an immutable client-safe snapshot.
export function numeroProposta(numeroPedido: number, versao: number, sequencia: number) { return `MIMO-${String(numeroPedido).padStart(6, '0')}-V${versao}-${String(sequencia).padStart(2, '0')}`; }
export function snapshotCliente(p: Pedido): Pedido { return { ...structuredClone(p), itens: p.itens.map(i => ({ ...i, custoInterno: null })), responsavelId: null, responsavelPedidoId: null }; }
export function podeVerProposta(papel: string, usuarioId: string, responsavelPedido: string | null) { return ehGestao(papel) || papel === 'administrativo' || (papel === 'vendedor' && usuarioId === responsavelPedido); }

export const ORDENS = { atualizado_desc: ['updated_at', false], atualizado_asc: ['updated_at', true], numero_desc: ['numero', false], numero_asc: ['numero', true], total_desc: ['total', false], total_asc: ['total', true] } as const;
const dataFiltroPedido = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => {
  const data = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === v;
}, 'Informe uma data válida.');
export const filtroPedidosSchema = z.object({
  pagina: z.number().int().min(1).max(100_000).default(1), porPagina: z.number().int().min(10).max(100).default(25),
  status: z.enum(['rascunho', 'aguardando_pagamento', 'confirmado', 'faturado', 'enviado', 'entregue', 'cancelado']).nullable().default(null),
  busca: z.string().trim().max(100).default(''), inicio: dataFiltroPedido.nullable().default(null), fim: dataFiltroPedido.nullable().default(null),
  ordem: z.enum(Object.keys(ORDENS) as [keyof typeof ORDENS, ...Array<keyof typeof ORDENS>]).default('atualizado_desc'),
  incluirContexto: z.boolean().optional(),
  // Presente = Painel de pedidos: filtra pelo próximo passo e devolve a contagem de cada aba.
  aba: z.enum(Object.keys(ABAS_PEDIDOS) as [AbaPedidos, ...AbaPedidos[]]).optional(),
}).refine((v) => !v.inicio || !v.fim || v.inicio <= v.fim, 'A data inicial deve ser anterior ou igual à final.');
export type FiltroPedidos = z.infer<typeof filtroPedidosSchema>;
export function intervalo(f: FiltroPedidos) { const de = (f.pagina - 1) * f.porPagina; return { de, ate: de + f.porPagina - 1 }; }
export function buscaSegura(t: string) { return t.replace(/[%_,().*\\]/g, ' ').trim(); }
export function totalPaginas(total: number, porPagina: number) { return Math.max(1, Math.ceil(total / porPagina)); }

// Indicators count one row per order (latest state), so editing or reopening never duplicates.
export function indicadoresTira(pedidos: PedidoSalvo[]) {
  const ultimo = new Map<string, PedidoSalvo>(); for (const p of pedidos) { const x = ultimo.get(p.id); if (!x || x.versao < p.versao) ultimo.set(p.id, p); }
  const lista = [...ultimo.values()]; const ativos = lista.filter(p => p.status !== 'cancelado'); const conf = ativos.filter(p => ['confirmado', 'faturado', 'enviado', 'entregue'].includes(p.status));
  const fat = ativos.filter(p => ['faturado', 'enviado', 'entregue'].includes(p.status));
  const bon = (l: PedidoSalvo[]) => l.reduce((s, p) => { try { return s + calcularPedido(p.documento).bonificacoes; } catch { return s; } }, 0);
  return { confirmados: conf.length, faturados: fat.length, cancelados: lista.length - ativos.length, valorConfirmado: conf.reduce((s, p) => s + p.total, 0), valorFaturado: fat.reduce((s, p) => s + p.total, 0), fretes: conf.reduce((s, p) => s + p.frete, 0), bonificacoes: bon(conf), recebidos: ativos.reduce((s, p) => s + p.recebimentos.reduce((a, r) => a + (r?.valor ?? 0), 0), 0) };
}
// Redaction is applied at the server boundary as well as in safe database views.
export function documentoPorPapel(p: Pedido, papel: string): Pedido {
  return ehGestao(papel) ? p : { ...p, itens: p.itens.map(i => ({ ...i, custoInterno: null })) };
}
export function brindesPorPapel(brindes: Brinde[], papel: string): Brinde[] {
  return ehGestao(papel) ? brindes : brindes.map(b => ({ ...b, custoInterno: null }));
}
/** O Administrativo só altera as caixas: o resto vem do banco, porque a tela dele recebe os brindes sem custo e o apagaria ao salvar. */
export function configuracaoPorPapel<T extends { catalogo: unknown; modelos: unknown; taxas: unknown; brindes: unknown; caixas: unknown }>(papel: string, enviada: T, atual: T): T {
  if (ehGestao(papel)) return enviada;
  if (!podeCadastrarCaixa(papel)) throw new Error('Só administrador ou gestor altera configurações.');
  return { ...atual, caixas: enviada.caixas };
}
/** Responsável próprio do pedido: só administrador/gestor define, entre a equipe comercial ativa; os demais papéis mantêm o anterior. */
export function prepararResponsavel(p: Pedido, papel: string, anterior: Pedido | null, equipe: ReadonlySet<string>): Pedido {
  const antes = anterior?.responsavelPedidoId ?? null, pedido = p.responsavelPedidoId ?? null;
  if (!ehGestao(papel) || pedido === antes) return { ...p, responsavelPedidoId: antes };
  if (pedido !== null && !equipe.has(pedido)) throw new Error('Responsável indisponível: escolha um membro ativo da equipe comercial.');
  return { ...p, responsavelPedidoId: pedido };
}
export function prepararDocumento(p: Pedido, papel: string, cadastro: Produto[], brindes: Brinde[], taxas: number[], anterior: Pedido | null): Pedido {
  const catalogo = catalogoDaTabela(cadastro, p.tabela), trocouTabela = !!anterior && anterior.tabela !== p.tabela;
  const itens = p.itens.map(i => {
    if (!ehGestao(papel) && i.custoInterno !== null) throw new Error('Custo interno restrito à gestão.');
    const velho = anterior?.itens.find(x => x.id === i.id && x.codigo === i.codigo && x.brinde === i.brinde);
    if (velho) {
      // Trocou de tabela: o preço original é o da tabela nova, nunca o enviado pelo navegador.
      const naTabela = trocouTabela && velho.codigo && !velho.codigo.startsWith('BR:') ? catalogo.find(x => x.codigo === velho.codigo && x.ativo) : undefined;
      if (trocouTabela && velho.codigo && !velho.codigo.startsWith('BR:') && naTabela?.preco == null) throw new Error(`${velho.nome} não tem preço nesta tabela.`);
      const cadastrado=velho.codigo.startsWith('BR:')?brindes.find(b=>b.id===velho.codigo.slice(3)):undefined;
      const envioSeparado=velho.brinde&&(velho.codigo===''||(velho.codigo.startsWith('BR:')&&(i.envioSeparado??velho.envioSeparado??cadastrado?.envioSeparado??false)));
      return conferirEmbalagem({ ...i, nome: velho.nome, unidade: velho.unidade, tipo: velho.tipo, pesoG: velho.pesoG, precoOriginal: naTabela?.preco ?? velho.precoOriginal, custoInterno: ehGestao(papel) ? i.custoInterno : velho.custoInterno, envioSeparado });
    }
    if (i.codigo.startsWith('BR:')) {
      const b = brindes.find(b => b.id === i.codigo.slice(3) && b.ativo);
      if (!b || !i.brinde) throw new Error('Brinde indisponível.');
      return semEmbalagem({ ...i, nome: b.nome, unidade: b.unidade, pesoG: b.pesoG, tipo: 'outro' as const, precoOriginal: 0, precoNegociado: 0, custoInterno: b.custoInterno, envioSeparado: i.envioSeparado ?? b.envioSeparado ?? false });
    }
    if (!i.codigo && i.brinde) return semEmbalagem({ ...i, precoOriginal: 0, precoNegociado: 0, custoInterno: ehGestao(papel) ? i.custoInterno : null, envioSeparado: true });
    const produto = catalogo.find(x => x.codigo === i.codigo && x.ativo);
    if (!produto || produto.preco === null || produto.pesoG === null) throw new Error('Produto sem dados comerciais autorizados.');
    // Sem estoque: não entra como item novo; o que já estava gravado no pedido segue pelo caminho acima.
    if (produto.semEstoque) throw new Error(`${produto.nome} está sem estoque e não pode ser adicionado ao pedido.`);
    // Embalagem (caixas P/G) só fica se fechar com a capacidade do cadastro; senão o item volta para Unidades.
    return conferirEmbalagem({ ...i, nome: produto.nome, unidade: produto.unidade, tipo: produto.tipo, pesoG: produto.pesoG, precoOriginal: produto.preco, custoInterno: ehGestao(papel) ? i.custoInterno : null, envioSeparado: false }, produto);
  });
  const historica = anterior && anterior.pagamento.forma === p.pagamento.forma && anterior.pagamento.parcelas === p.pagamento.parcelas;
  const taxa = historica ? anterior.pagamento.taxaBps : taxas[p.pagamento.parcelas - 1];
  if (p.pagamento.forma === 'cartao' && (taxa === undefined || taxa !== p.pagamento.taxaBps)) throw new Error('Taxa de cartão divergente. Reabra as condições comerciais.');
  // A marca do "sem juros" só pode ser a regra vigente ou, com a mesma forma e parcelas, a já gravada no pedido.
  const semJurosAte = p.pagamento.semJurosAte;
  if (semJurosAte !== undefined && semJurosAte !== PARCELAS_SEM_JUROS && !(historica && semJurosAte === anterior.pagamento.semJurosAte))
    throw new Error('Condição de cartão sem juros divergente. Aba Pagamento: escolha de novo as parcelas e salve.');
  const documento = normalizarRemessaPrincipal({ ...p, itens });
  calcularPedido(documento);
  return documento;
}
export function validarTotais(p: Pedido, totais: {total: number; produtos: number; frete: number}) {
  const r = calcularPedido(p);
  if (r.total !== totais.total || r.produtos !== totais.produtos || r.frete !== totais.frete) throw new Error('Totais financeiros inconsistentes.');
  return r;
}

export function bloqueioAcao(papel: string, de: StatusPedido, para: StatusPedido, disponivel: boolean, salvo: boolean, igual: boolean) {
  if (!disponivel) return 'Gravação aguardando ativação.';
  if (!salvo) return 'Salve o pedido primeiro.';
  if (!igual) return 'Salve ou descarte as alterações primeiro.';
  if (!TRANSICOES[de].includes(para)) return `Indisponível em ${STATUS[de]}.`;
  return erroPermissaoStatus(papel, para);
}

export function prepararCaixas(entrada: Pedido, caixas: CaixaTipo[], anterior: Pedido|null): Pedido {
 const p=normalizarRemessaPrincipal(entrada);
 return {...p,volumes:p.volumes.map(v=>{
  const old=anterior?.volumes.find(x=>x.id===v.id&&x.caixa===v.caixa);
  if(old&&JSON.stringify(old.tipoCaixa??null)===JSON.stringify(v.tipoCaixa??null))return v;
  const c=caixas.find(c=>c.id===v.caixa&&c.ativo);if(!c)throw new Error('Caixa inativa ou indisponível.');
  const tipo=tipoDaCaixa(c);
  const padrao=CAIXAS_PADRAO.find(x=>x.id===v.caixa);
  if(!v.tipoCaixa&&padrao&&caixaConfere(c,padrao))return v;
  if(JSON.stringify(v.tipoCaixa)!==JSON.stringify(tipo))throw new Error('Dimensões da caixa divergentes. Reabra a logística.');
  return {...v,tipoCaixa:tipo};
 })};
}
