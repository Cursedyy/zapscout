// @vitest-environment happy-dom
// Teste de interface SIMULADO: renderiza as telas reais do Tira-pedido com um servidor falso em memória.
// Não usa banco, autenticação nem rede; não substitui os testes reais de banco (feitos com transação desfeita).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Suspense, type ComponentProps } from 'react';
import { render, screen, within, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { assinaturaFrete, sugerirCaixas, calcularPedido, carregarModelo, CATALOGO, MODELOS, novoPedido, type Pedido, type PedidoSalvo } from '@/lib/mimo-pedido';
import { CAIXAS_PADRAO } from '@/lib/mimo-tira-regras';
import { linhasTabelaProposta } from '@/lib/mimo-proposta';
import { temRascunhoPedido } from '@/lib/mimo-rascunho';
import { limparRascunhosMemoria } from '@/lib/mimo-rascunho-memoria';

const s = vi.hoisted(() => ({ papel: 'vendedor' as string, primeiraCompra: false as boolean, chaveRascunho: null as any, pedidos: [] as any[], versoes: [] as any[], propostas: [] as any[], chamadas: [] as { fn: string; data: any }[], seq: 0 }));
const LEAD = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const ADMIN = '44444444-4444-4444-8444-444444444444';

vi.mock('@tanstack/react-start', () => {
  const chain: any = { middleware: () => chain, inputValidator: () => chain, validator: () => chain, handler: () => () => Promise.resolve() };
  return { useServerFn: (f: any) => f, createServerFn: () => chain };
});
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/lib/mimo-frete.functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mimo-frete.functions')>()),
  ultimaEntregaClienteMimo: async () => null,
}));
// Sem chave (padrão daqui) o rascunho não é gravado nem recuperado; o teste de rascunho define uma.
vi.mock('@/lib/mimo-rascunho.functions', () => ({ prepararChaveRascunhoMimo: async () => s.chaveRascunho }));
vi.mock('@/lib/mimo-comercial.functions',()=>({
 abrirLeadComercialMimo:async({data}:any)=>{registrar('abrir-lead-compartilhado',data);return {id:data.id,nome_empresa:'Cliente compartilhado sintético',nome_contato:'Contato sintético',telefone:'',responsavel_id:'33333333-3333-4333-8333-333333333333'};},
}));

function registrar(fn: string, data: any) { s.chamadas.push({ fn, data }); }
function versionar(p: any, acao: string) { s.versoes.push({ id: crypto.randomUUID(), pedido_id: p.id, versao: p.versao, acao, created_at: new Date().toISOString(), autor_id: USER, documento: structuredClone(p.documento), snapshot: { status: p.status, total: p.total }, detalhes: {} }); }
function totais(d: Pedido) { const r = calcularPedido(d); return { total: r.total, produtos: r.produtos, frete: r.frete }; }

vi.mock('@/lib/mimo-pedido.functions', () => ({
  carregarTiraMimo: async () => ({ empresaId: 'e', usuarioId: USER, papel: s.papel, disponivel: true, estruturasDisponiveis: true, leads: [{ id: LEAD, nome_empresa: 'Cliente Sintético', nome_contato: 'Teste', telefone: '', responsavel_id: USER }], pedidos: [], catalogo: CATALOGO, modelos: MODELOS, taxas: Array.from({ length: 12 }, (_, i) => (i === 0 ? 313 : i < 6 ? 368 : 589)), brindes: [], caixas: CAIXAS_PADRAO, configVersao: null, responsaveis: [{ id: USER, nome: 'Vendedora Sintética' }, { id: ADMIN, nome: 'Admin Sintético' }] }),
  listarPedidosMimo: async ({ data }: any) => { registrar('listar', data); const f = s.pedidos.filter(p => !data.status || p.status === data.status); const ini = (data.pagina - 1) * data.porPagina; return { itens: f.slice(ini, ini + data.porPagina), total: f.length }; },
  salvarPedidoMimo: async ({ data }: any) => {
    registrar('salvar', data);
    const atual = s.pedidos.find(p => p.id === data.id);
    if (atual && atual.versao !== data.versao) throw new Error('Pedido alterado por outra pessoa. Reabra antes de salvar.');
    const doc = { ...data.pedido, cliente: 'Cliente Sintético' };
    if (atual) { Object.assign(atual, { documento: doc, versao: atual.versao + 1, status: doc.status, ...totais(doc), updated_at: new Date().toISOString() }); versionar(atual, 'salvar'); return atual; }
    const novo = { id: data.id, numero: ++s.seq, versao: 1, empresa_id: 'e', lead_id: doc.leadId, documento: doc, pix: null, recebimentos: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString(), status: doc.status, ...totais(doc) };
    s.pedidos.push(novo); versionar(novo, 'salvar'); return novo;
  },
  receberPedidoMimo: async ({ data }: any) => { registrar('receber', data); const p = s.pedidos.find(x => x.id === data.id); const r = { operacao: data.operacao, valor: data.valor, usuarioId: USER, confirmadoEm: new Date().toISOString() }; p.recebimentos = [...p.recebimentos, r]; if (p.documento.pagamento.forma === 'pix') p.pix = r; p.versao++; versionar(p, 'recebimento'); return p; },
  alterarStatusPedidoMimo: async ({ data }: any) => { registrar('status', data); const p = s.pedidos.find(x => x.id === data.id); p.status = data.status; p.documento = { ...p.documento, status: data.status, pagamento: { ...p.documento.pagamento, faturadoEm: data.faturadoEm ?? p.documento.pagamento.faturadoEm } }; p.versao++; versionar(p, 'status'); return p; },
  historicoPedidoMimo: async ({ data }: any) => s.versoes.filter(v => v.pedido_id === data.id).sort((a, b) => b.versao - a.versao),
  restaurarVersaoMimo: async ({ data }: any) => { registrar('restaurar', data); const p = s.pedidos.find(x => x.id === data.id); const o = s.versoes.find(v => v.pedido_id === data.id && v.versao === data.versaoOrigem); p.documento = structuredClone(o.documento); p.versao++; versionar(p, 'restaurar'); return p; },
  emitirPropostaMimo: async ({ data }: any) => { registrar('emitir', data); const p = s.pedidos.find(x => x.id === data.id); const id = crypto.randomUUID(); const numero = `MIMO-${String(p.numero).padStart(6, '0')}-V${p.versao}-01`; s.propostas.push({ id, pedido_id: p.id, numero, versao: p.versao, created_at: new Date().toISOString(), autor_id: USER, documento: p.documento }); return { id, numero }; },
  listarPropostasMimo: async ({ data }: any) => s.propostas.filter(x => x.pedido_id === data.id),
  arquivoPropostaMimo: async ({ data }: any) => { registrar('arquivo', data); const x = s.propostas.find(y => y.id === data.id); return { numero: x.numero, base64: btoa('%PDF-1.4 teste') }; },
  buscarClientesTiraMimo: async () => [{id:LEAD,nome_empresa:'Cliente Sintético',nome_contato:'Teste',telefone:'',responsavel_id:USER}],
  configurarTiraMimo: async () => { throw new Error('não usado'); },
  // Cliente com compra anterior: a política não interfere nos fluxos antigos; o teste dela fica à parte.
  contextoCreditoPedidoMimo: async ({ data }: any) => ({ primeiraCompra: s.primeiraCompra, recebido: (s.pedidos.find(p => p.id === data.id)?.recebimentos ?? []).reduce((t: number, r: any) => t + r.valor, 0) }),
  aprovarCreditoPedidoMimo: async ({ data }: any) => { registrar('aprovar-credito', data); return { salvo: true }; },
}));

const { MimoTiraPage } = await import('@/components/mimo-tira-page');
const { EditorPedido } = await import('@/components/mimo-pedido-editor');
const { carregarTiraMimo } = await import('@/lib/mimo-pedido.functions');

function inicial(status: Pedido['status'] = 'rascunho'): Pedido {
  const m = MODELOS.find(x => x.nome.includes('Inicial'))!;
  let p: Pedido = { ...novoPedido(), leadId: LEAD, cliente: 'Cliente Sintético', itens: carregarModelo(m, CATALOGO), status };
  p = { ...p, volumes: sugerirCaixas(p.itens).map(v => ({ ...v, confirmado: true })), destinoCep: '01001000', endereco: 'Endereço sintético', fretePagador: 'cliente' };
  return { ...p, cotacoes: [{ id: 'c1', modalidade: 'Manual', prazo: '3 dias', modo: 'remessa', valor: 3000, valoresVolumes: {}, oficial: true, assinatura: assinaturaFrete(p), registradaEm: '2026-10-30T16:00:00Z' }], cotacaoId: 'c1' } as Pedido;
}
function semear(status: PedidoSalvo['status'], extra: Partial<PedidoSalvo> = {}) { const doc = inicial(status); const p = { id: crypto.randomUUID(), numero: ++s.seq, versao: 1, empresa_id: 'e', lead_id: LEAD, documento: doc, pix: null, recebimentos: [], created_at: '2026-10-30T12:00:00Z', updated_at: '2026-10-30T12:00:00Z', status, ...totais(doc), ...extra }; s.pedidos.push(p); versionar(p, 'salvar'); return p; }
async function montar(papel: string) {
  s.papel = papel; const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><Suspense fallback={<p>carregando</p>}><MimoTiraPage /></Suspense></QueryClientProvider>);
  await screen.findByRole('heading', { name: 'Tira-pedido MiMo' });
}
async function escolher(user: ReturnType<typeof userEvent.setup>, label: string, opcao: RegExp | string) { await user.click(screen.getByRole('combobox', { name: label })); await user.click(await screen.findByRole('option', { name: opcao })); }
async function abrirPedido(user: ReturnType<typeof userEvent.setup>, numero: number) { await user.click(await screen.findByRole('button', { name: new RegExp(`#${numero} ·`) })); await screen.findByRole('button', { name: /Salvar pedido/ }); }

beforeEach(() => {
  Object.assign(s, { pedidos: [], versoes: [], propostas: [], chamadas: [], seq: 0, primeiraCompra: false, chaveRascunho: null });
  Element.prototype.hasPointerCapture ??= () => false; Element.prototype.releasePointerCapture ??= () => {}; Element.prototype.scrollIntoView ??= () => {};
  window.confirm = vi.fn(() => true);
  URL.createObjectURL = vi.fn(() => 'blob:teste'); URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Tira-pedido · interface com servidor simulado', () => {
  it('mostra os códigos por embalagem e usa na proposta o código da unidade vendida', async () => {
    const user = userEvent.setup();
    await montar('administrador');
    await user.click(screen.getByRole('tab', { name: 'Catálogo' }));
    expect(screen.getByText('Caixa (60 un.) M001 · Display DP001 · Unidade UN001')).toBeTruthy();
    expect(screen.getByText('Caixa (12 un.) M030 · Unidade UN030')).toBeTruthy();
    const itens = inicial().itens;
    expect(linhasTabelaProposta({ ...novoPedido(), itens })[0][0]).toBe('DP001');
    expect(linhasTabelaProposta({ ...novoPedido(), itens })[3][0]).toBe('UN004');
  });

  it('resume os tipos de caixa na aba Logística e abre a edição da caixa escolhida', async () => {
    const user = userEvent.setup();
    await montar('administrador');
    await user.click(screen.getByRole('tab', { name: 'Logística' }));
    const tipos = screen.getByRole('list', { name: 'Tipos de caixa' });
    expect(within(tipos).getAllByRole('listitem')).toHaveLength(CAIXAS_PADRAO.length);
    await user.click(within(tipos).getByRole('button', { name: 'Editar caixa G' }));
    const modal = await screen.findByRole('dialog', { name: 'Caixa em edição' });
    const nome = within(modal).getByRole('textbox', { name: 'Nome da caixa' }) as HTMLInputElement;
    expect(nome.value).toBe('Caixa G');
  });

  it.each([['administrativo', true], ['vendedor', false]] as const)('Logística: %s cadastra caixa = %s', async (papel, pode) => {
    const user = userEvent.setup();
    await montar(papel);
    await user.click(screen.getByRole('tab', { name: 'Logística' }));
    expect(!!screen.queryByRole('button', { name: 'Cadastrar caixa' })).toBe(pode);
    expect(!!screen.queryByRole('button', { name: 'Salvar configurações' })).toBe(pode);
    await user.click(screen.getByRole('tab', { name: 'Catálogo' }));
    expect(screen.queryByRole('button', { name: 'Cadastrar produto' })).toBeNull();
  });

  it('resume as caixas e permite ajustar e remover um volume vazio', async () => {
    const user = userEvent.setup();
    const pedido = semear('rascunho');
    await montar('vendedor');
    await abrirPedido(user, pedido.numero);
    await user.click(screen.getByRole('tab', { name: 'Entrega e frete' }));

    const caixas = screen.getByRole('region', { name: 'Caixas da remessa' });
    const primeiro = within(caixas).getByText('Volume 1').closest('details')!;
    expect(primeiro.open).toBe(false);
    expect(primeiro.querySelector('summary')?.textContent).toMatch(/cm.*Conferido/);
    await user.click(primeiro.querySelector('summary')!);
    expect(primeiro.open).toBe(true);
    expect(within(primeiro).getByRole('combobox', { name: 'Caixa do volume 1' })).toBeTruthy();
    expect(within(primeiro).getByText(/Produtos nesta caixa/).closest('details')?.open).toBe(false);

    await user.click(within(caixas).getByRole('button', { name: 'Adicionar volume' }));
    const indice = pedido.documento.volumes.length + 1;
    const novo = within(caixas).getByText(`Volume ${indice}`).closest('details')!;
    await user.click(novo.querySelector('summary')!);
    await escolher(user, `Caixa do volume ${indice}`, /Caixa G/);
    expect(novo.querySelector('summary')?.textContent).toMatch(/Caixa G/);
    await user.click(within(novo).getByRole('button', { name: `Remover volume ${indice}` }));
    expect(within(caixas).queryByText(`Volume ${indice}`)).toBeNull();
  });

  it('abre pedido diretamente para lead compartilhado de outro responsável',async()=>{
    const qc=new QueryClient({defaultOptions:{queries:{retry:false}}});
    render(<QueryClientProvider client={qc}><Suspense fallback={<p>carregando</p>}><MimoTiraPage search={{lead:LEAD}}/></Suspense></QueryClientProvider>);
    expect(await screen.findByRole('button',{name:/Salvar pedido/})).toBeTruthy();
    expect(s.chamadas.filter(c=>c.fn==='abrir-lead-compartilhado').map(c=>c.data)).toEqual([{id:LEAD}]);
  });
  it('busca o cliente em um campo só, mostra contato na lista e permite trocar', async () => {
    const user = userEvent.setup(); await montar('vendedor');
    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    const campo = screen.getByRole('combobox', { name: 'Cliente / lead *' }) as HTMLInputElement;
    expect(screen.queryByLabelText('Pesquisar cliente pelo nome')).toBeNull();
    await user.click(campo);
    expect(screen.getByText(/Leads mais recentes/)).toBeTruthy();
    await user.type(campo, 'teste');
    const opcao = await screen.findByRole('option', { name: /Cliente Sintético/ });
    expect(opcao.textContent).toMatch(/Teste/);
    await user.keyboard('{Enter}');
    expect(campo.value).toBe('Cliente Sintético');
    expect(screen.queryByRole('option', { name: /Cliente Sintético/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Limpar cliente escolhido' }));
    expect(campo.value).toBe('');
    await user.click(campo);
    await user.type(campo, 'zzz não existe');
    expect(await screen.findByText(/Nenhum lead encontrado/)).toBeTruthy();
  });
  it('vendedor cria pedido com PDV Inicial (R$ 899,65 de tabela, 5% no Pix), salva e reabre na lista', async () => {
    const user = userEvent.setup(); await montar('vendedor');
    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    await escolher(user, 'Cliente / lead *', /Cliente Sintético/);
    await escolher(user, 'Modelo de PDV', /PDV Inicial/);
    expect(screen.queryByRole('button', { name: 'Carregar modelo' })).toBeNull();
    // Pedido novo nasce no Pix com 5% automáticos: R$ 899,65 − R$ 44,98.
    expect(screen.getAllByText(/854,67/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: /Salvar pedido/ }));
    await waitFor(() => expect(s.chamadas.some(c => c.fn === 'salvar')).toBe(true));
    const salvo = s.chamadas.find(c => c.fn === 'salvar')!.data;
    expect(salvo.versao).toBe(0); expect(salvo.pedido.leadId).toBe(LEAD); expect(salvo.pedido.itens.length).toBe(12);
    expect(calcularPedido(salvo.pedido).total).toBe(85467);
    expect(salvo.pedido.descontoPixAutomatico).toBe(true);
    await abrirPedido(user, 1);
    const tabela = await screen.findByRole('table', { name: 'Itens do pedido' });
    const quantidade = within(tabela).getByRole('textbox', { name: /Quantidade de DP001/ }) as HTMLInputElement;
    expect(quantidade.value).toBe('4');
  });

  it('rodapé simples: total visível, pendências destacadas e brinde externo em um passo', async () => {
    const user = userEvent.setup(); await montar('vendedor');
    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    expect(screen.getByRole('region', { name: 'Resumo financeiro' }).textContent).toContain('Total cobrado');
    expect(screen.getByText('Falta para concluir o pedido')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Adicionar brinde' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Brinde' }));
    const painel = screen.getByRole('region', { name: 'Adicionar brinde' });
    await escolher(user, 'Tipo de brinde', 'Brinde externo');
    await user.type(within(painel).getByRole('textbox', { name: 'Nome do brinde externo' }), 'Ecobag sintética');
    await user.click(within(painel).getByRole('button', { name: /Adicionar/ }));
    expect((await screen.findAllByText(/Ecobag sintética/)).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Brinde' }));
    expect(screen.queryByRole('region', { name: 'Adicionar brinde' })).toBeNull();
  });

  it('monta o pedido pela tabela, atualiza os totais e mantém os ajustes por item', async () => {
    const user = userEvent.setup();
    await montar('vendedor');
    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    await escolher(user, 'Cliente / lead *', /Cliente Sintético/);
    const tabela = screen.getByRole('table', { name: 'Itens do pedido' });
    for (const coluna of ['Código', 'Valor unit.', 'Produto', 'Cx P', 'Cx G', 'Preço', 'Preço sugerido', 'Qtd. pedido', 'Total fábrica']) {
      expect(within(tabela).getByRole('columnheader', { name: coluna })).toBeTruthy();
    }
    const quantidade = within(tabela).getByRole('textbox', { name: /Quantidade de DP001/ }) as HTMLInputElement;
    expect(quantidade.value).toBe('');
    await user.type(quantidade, '2');
    const linha = quantidade.closest('tr')!;
    const celulas = within(linha).getAllByRole('cell').map(c => c.textContent);
    expect(celulas[1]).toMatch(/3,78/);
    expect(celulas.slice(2, 4)).toEqual(['4', '8']);
    expect(celulas).toContain('R$ 85,05');
    expect(celulas.at(-1)).toMatch(/113,40/);
    const geleia = within(tabela).getByRole('textbox', { name: /Quantidade de UN030/ }).closest('tr')!;
    expect(within(geleia).getByRole('rowheader').textContent).toContain('Geleia de morango');
    expect(within(geleia).getAllByRole('cell').slice(2, 4).map(c => c.textContent)).toEqual(['—', '12']);
    await user.click(within(linha).getByRole('button', { name: /Ajustar Barrinha Banana/ }));
    const ajustes = await screen.findByRole('dialog', { name: 'Ajustar item' });
    const campo = within(ajustes).getByRole('textbox', { name: 'Desconto (%)' });
    await user.clear(campo);
    await user.type(campo, '10');
    await user.click(within(ajustes).getByRole('button', { name: 'Concluir ajustes' }));
    expect(within(linha).getAllByRole('cell').at(-1)?.textContent).toMatch(/102,06/);

    const outra = within(tabela).getByRole('textbox', { name: /Quantidade de DP002/ }) as HTMLInputElement;
    await user.type(outra, '3');
    await user.clear(outra);
    await user.type(outra, '0');
    await user.tab();
    expect(outra.value).toBe('');

    await user.click(screen.getByRole('button', { name: /Salvar pedido/ }));
    await waitFor(() => expect(s.chamadas.some(c => c.fn === 'salvar')).toBe(true));
    const salvo = s.chamadas.find(c => c.fn === 'salvar')!.data.pedido;
    expect(salvo.itens).toHaveLength(1);
    expect(salvo.itens[0]).toMatchObject({ codigo: 'M001', quantidade: 2, desconto: { modo: 'percentual', valor: 1000 } });
    // R$ 102,06 após o desconto do item, menos os 5% automáticos do Pix.
    expect(calcularPedido(salvo).total).toBe(9696);
  });

  it('lança itens em caixas P/G, mostra a conversão e reabre como caixas', async () => {
    const user = userEvent.setup();
    await montar('vendedor');
    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    await escolher(user, 'Cliente / lead *', /Cliente Sintético/);
    const tabela = screen.getByRole('table', { name: 'Itens do pedido' });
    // Geleia não tem caixa P: o seletor só oferece Unidades e Caixa G.
    const modoGeleia = within(tabela).getByRole('combobox', { name: /Lançar UN030/ }) as HTMLSelectElement;
    expect(Array.from(modoGeleia.options).map((o) => o.textContent)).toEqual(['Un.', 'Cx G']);

    await user.selectOptions(within(tabela).getByRole('combobox', { name: /Lançar DP001/ }), 'G');
    const caixas = within(tabela).getByRole('textbox', { name: /Quantidade de DP001.* em caixas G/ }) as HTMLInputElement;
    await user.type(caixas, '3');
    const linha = caixas.closest('tr')!;
    expect(linha.textContent).toContain('3 caixas G = 24 displays');
    expect(within(linha).getAllByRole('cell').at(-1)?.textContent).toMatch(/1.360,80/);

    // Misturinha em caixa P (8 unidades) e depois de volta para Unidades, mantendo a quantidade.
    await user.selectOptions(within(tabela).getByRole('combobox', { name: /Lançar UN004/ }), 'P');
    await user.type(within(tabela).getByRole('textbox', { name: /Quantidade de UN004.* em caixas P/ }), '1');
    await user.selectOptions(within(tabela).getByRole('combobox', { name: /Lançar UN004/ }), 'U');
    expect((within(tabela).getByRole('textbox', { name: /Quantidade de UN004/ }) as HTMLInputElement).value).toBe('8');

    await user.click(screen.getByRole('button', { name: /Salvar pedido/ }));
    await waitFor(() => expect(s.chamadas.some(c => c.fn === 'salvar')).toBe(true));
    const salvo = s.chamadas.find(c => c.fn === 'salvar')!.data.pedido;
    expect(salvo.itens.find((i: any) => i.codigo === 'M001')).toMatchObject({ quantidade: 24, embalagem: { tipo: 'G', caixas: 3 } });
    const bolo = salvo.itens.find((i: any) => i.codigo === 'M004');
    expect(bolo.quantidade).toBe(8);
    expect(bolo).not.toHaveProperty('embalagem');

    await abrirPedido(user, 1);
    const reaberta = await screen.findByRole('table', { name: 'Itens do pedido' });
    const reaberto = within(reaberta).getByRole('textbox', { name: /Quantidade de DP001.* em caixas G/ }) as HTMLInputElement;
    expect(reaberto.value).toBe('3');
    expect((within(reaberta).getByRole('combobox', { name: /Lançar DP001/ }) as HTMLSelectElement).value).toBe('G');
    expect(reaberto.closest('tr')!.textContent).toContain('3 caixas G = 24 displays');
  });

  it('navega entre as quantidades visíveis com Enter e as setas verticais', async () => {
    const user = userEvent.setup();
    await montar('vendedor');
    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    const tabela = within(screen.getByRole('table', { name: 'Itens do pedido' }));
    const quantidade = (codigo: string) =>
      tabela.getByRole('textbox', { name: new RegExp(`Quantidade de ${codigo}`) }) as HTMLInputElement;

    await user.click(quantidade('DP001'));
    await user.keyboard('2{Enter}');
    expect(document.activeElement).toBe(quantidade('DP002'));
    expect(quantidade('DP001').value).toBe('2');

    await user.keyboard('3{ArrowDown}');
    expect(document.activeElement).toBe(quantidade('DP003'));
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(quantidade('DP002'));
    expect(quantidade('DP002').selectionEnd).toBe(1);
    expect(quantidade('DP002').selectionStart).toBe(0);
    await user.keyboard('0{Enter}');
    expect(quantidade('DP002').value).toBe('');
    expect(document.activeElement).toBe(quantidade('DP003'));

    await user.type(screen.getByRole('textbox', { name: 'Buscar produto por código ou nome' }), 'Bolo');
    await user.click(quantidade('UN004'));
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(quantidade('UN004'));
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(quantidade('UN006'));
    const busca = screen.getByRole('textbox', { name: 'Buscar produto por código ou nome' });
    await user.clear(busca);
    await user.type(busca, 'UN001');
    expect(tabela.getAllByRole('textbox')).toEqual([quantidade('DP001')]);
  });

  it('vendedor não consegue faturar, enviar, entregar, cancelar nem confirmar recebimento', async () => {
    semear('confirmado'); const user = userEvent.setup(); await montar('vendedor'); await abrirPedido(user, 1);
    for (const nome of ['Faturar', 'Cancelar pedido']) expect((screen.getByRole('button', { name: nome }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Pagamento' }));
    expect((await screen.findByRole('button', { name: /Confirmar pagamento PIX/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(s.chamadas.filter(c => c.fn === 'status' || c.fn === 'receber')).toHaveLength(0);
  });

  it('mostra a etapa atual e somente as ações possíveis nela', async () => {
    semear('confirmado'); const user = userEvent.setup(); await montar('gestor'); await abrirPedido(user, 1);
    const andamento = within(screen.getByRole('region', { name: 'Andamento do pedido' }));
    expect(andamento.getAllByRole('listitem').find(li => li.getAttribute('aria-current') === 'step')?.textContent).toBe('Confirmado');
    expect(andamento.getAllByRole('button').map(b => b.textContent)).toEqual(['Voltar a rascunho', 'Voltar a aguardar pagamento', 'Faturar', 'Cancelar pedido']);
  });

  it('gestor: PIX pendente bloqueia faturamento; após confirmar PIX fatura, envia e entrega', async () => {
    const p = semear('confirmado'); const user = userEvent.setup(); await montar('gestor'); await abrirPedido(user, 1);
    await user.click(screen.getByRole('button', { name: 'Faturar' }));
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByRole('alert').textContent).toMatch(/PIX/);
    expect((within(dlg).getByRole('button', { name: 'Faturar' }) as HTMLButtonElement).disabled).toBe(true);
    await user.keyboard('{Escape}');
    // Recebimento PIX simulado direto no servidor falso (o campo de valor é validado nos testes de regras).
    p.pix = { valor: p.total, usuarioId: USER, confirmadoEm: new Date().toISOString() }; p.recebimentos = [p.pix];
    await user.click(screen.getByRole('button', { name: /Voltar aos pedidos/ })); await abrirPedido(user, 1);
    for (const destino of ['Faturar', 'Enviar', 'Entregar']) {
      await user.click(screen.getByRole('button', { name: destino }));
      const d = await screen.findByRole('dialog'); await user.click(within(d).getByRole('button', { name: destino }));
      await waitFor(() => expect(s.chamadas.filter(c => c.fn === 'status')).toHaveLength(['Faturar', 'Enviar', 'Entregar'].indexOf(destino) + 1));
      await abrirPedido(user, 1);
    }
    expect(s.chamadas.filter(c => c.fn === 'status').map(c => c.data.status)).toEqual(['faturado', 'enviado', 'entregue']);
    expect(s.chamadas.find(c => c.data.status === 'faturado')!.data.faturadoEm).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('gestor cancela somente com motivo de pelo menos 5 caracteres', async () => {
    semear('rascunho'); const user = userEvent.setup(); await montar('gestor'); await abrirPedido(user, 1);
    await user.click(screen.getByRole('button', { name: 'Cancelar pedido' }));
    const d = await screen.findByRole('dialog');
    await user.type(within(d).getByLabelText('Motivo do cancelamento'), 'abc');
    await user.click(within(d).getByRole('button', { name: 'Cancelar pedido' }));
    expect((await within(d).findByRole('alert')).textContent).toMatch(/mínimo 5/);
    expect(s.chamadas.filter(c => c.fn === 'status')).toHaveLength(0);
    await user.type(within(d).getByLabelText('Motivo do cancelamento'), ' cliente desistiu');
    await user.click(within(d).getByRole('button', { name: 'Cancelar pedido' }));
    await waitFor(() => expect(s.chamadas.find(c => c.fn === 'status')?.data).toMatchObject({ status: 'cancelado', motivo: 'abc cliente desistiu' }));
  });

  it('histórico compara versões e restaura criando nova versão', async () => {
    const p = semear('rascunho'); p.documento = { ...p.documento, observacoes: 'segunda' }; p.versao = 2; versionar(p, 'salvar');
    const user = userEvent.setup(); await montar('vendedor'); await abrirPedido(user, 1);
    await user.click(screen.getByRole('tab', { name: 'Histórico' }));
    await escolher(user, 'Comparar versão anterior', 'Versão 1'); await escolher(user, 'Com versão posterior', 'Versão 2');
    expect(screen.getByRole('columnheader', { name: 'Versão 1' })).toBeTruthy();
    const restaurar = screen.getAllByRole('button', { name: /Restaurar como nova versão/ });
    expect((restaurar[0] as HTMLButtonElement).disabled).toBe(true); // versão atual
    await user.click(restaurar[1]);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Criar nova versão/ }));
    await waitFor(() => expect(s.chamadas.find(c => c.fn === 'restaurar')?.data).toEqual({ id: p.id, versaoAtual: 2, versaoOrigem: 1 }));
  });

  it('emite proposta da versão salva, lista e baixa o arquivo arquivado', async () => {
    semear('rascunho'); const user = userEvent.setup(); await montar('vendedor'); await abrirPedido(user, 1);
    await user.click(screen.getByRole('tab', { name: 'Proposta' }));
    await user.click(screen.getByRole('button', { name: /Emitir proposta da versão salva/ }));
    expect(await screen.findByText('MIMO-000001-V1-01')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Baixar MIMO-000001-V1-01' }));
    await waitFor(() => expect(s.chamadas.some(c => c.fn === 'arquivo')).toBe(true));
    expect(JSON.stringify(s.propostas[0].documento)).not.toMatch(/"custoInterno":\d/);
  });

  it('lista filtra por status, pagina e indicadores não contam cancelados', async () => {
    for (let i = 0; i < 27; i++) semear('confirmado'); semear('cancelado');
    const user = userEvent.setup(); await montar('administrador');
    expect(await screen.findByText(/Página 1 de 2 · 28 pedidos/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(await screen.findByText(/Página 2 de 2/)).toBeTruthy();
    await escolher(user, 'Filtrar status', 'Cancelado');
    expect(await screen.findByText(/Página 1 de 1 · 1 pedidos/)).toBeTruthy();
    expect(s.chamadas.filter(c => c.fn === 'listar').at(-1)!.data).toMatchObject({ status: 'cancelado', pagina: 1 });
    const ind = (rotulo: string) => screen.getByText(rotulo).closest('div')!.querySelector('strong')!.textContent;
    await waitFor(() => expect(ind('Confirmados')).toBe('0'));
    expect(ind('Receita cobrada')).toMatch(/0,00/);
  });

  const listaVencimentos = () => within(screen.getByRole('list', { name: 'Vencimentos do boleto' }));
  const vencimentos = () => listaVencimentos().getAllByRole('listitem').map(li => li.textContent);
  const alertas = () => screen.queryAllByRole('alert').map(a => a.textContent ?? '').join(' | ');

  it('boleto aceita atalhos, prazo digitado e remoção de vencimentos', async () => {
    const user = userEvent.setup(); await montar('vendedor');
    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    await escolher(user, 'Cliente / lead *', /Cliente Sintético/);
    await escolher(user, 'Modelo de PDV', /PDV Inicial/);
    await user.click(screen.getByRole('tab', { name: 'Pagamento' }));
    await escolher(user, 'Forma de pagamento', 'Boleto');

    const prazo = screen.getByRole('spinbutton', { name: 'Outro prazo do boleto (dias)' }) as HTMLInputElement;
    expect(vencimentos()).toEqual(['14 dias']);
    expect((listaVencimentos().getByRole('button', { name: 'Remover vencimento de 14 dias' }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(prazo, '45');
    await user.click(screen.getByRole('button', { name: 'Adicionar prazo' }));
    await user.type(prazo, '30{Enter}');
    await user.click(screen.getByRole('checkbox', { name: '21 dias' }));
    expect(vencimentos()).toEqual(['14 dias', '21 dias', '30 dias', '45 dias']);
    expect(prazo.value).toBe('');
    await user.type(prazo, '181{Enter}');
    expect(alertas()).toMatch(/1 a 180/);
    await user.clear(prazo);
    await user.type(prazo, '30{Enter}');
    expect(alertas()).toMatch(/30 dias já está na lista/);
    await user.clear(prazo);
    await user.click(listaVencimentos().getByRole('button', { name: 'Remover vencimento de 14 dias' }));
    await user.click(screen.getByRole('checkbox', { name: '21 dias' }));
    expect(vencimentos()).toEqual(['30 dias', '45 dias']);
    expect((screen.getByRole('checkbox', { name: '14 dias' }) as HTMLInputElement).checked).toBe(false);
    expect(alertas()).not.toMatch(/já está na lista/);

    await user.click(screen.getByRole('button', { name: /Salvar pedido/ }));
    await waitFor(() => expect(s.chamadas.some(c => c.fn === 'salvar')).toBe(true));
    expect(s.chamadas.find(c => c.fn === 'salvar')!.data.pedido.pagamento).toMatchObject({ forma: 'boleto', diasBoleto: ['30', '45'] });
    await abrirPedido(user, 1);
    await user.click(screen.getByRole('tab', { name: 'Pagamento' }));
    expect(vencimentos()).toEqual(['30 dias', '45 dias']);
  }, 15_000);

  it('dados para faturamento chegam à proposta e à gravação e voltam ao reabrir', async () => {
    const user = userEvent.setup(); await montar('vendedor');
    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    await escolher(user, 'Cliente / lead *', /Cliente Sintético/);
    await escolher(user, 'Modelo de PDV', /PDV Inicial/);
    await user.click(screen.getByRole('tab', { name: 'Pagamento' }));

    const campo = (nome: string) => within(screen.getByRole('region', { name: 'Dados para faturamento' })).getByRole('textbox', { name: nome }) as HTMLInputElement;
    await user.type(campo('Razão social'), '  Empresa Fictícia de Testes Ltda ');
    await user.type(campo('CNPJ ou CPF'), '00000000000000');
    expect(campo('Razão social').value).toBe('Empresa Fictícia de Testes Ltda');
    await user.type(campo('Inscrição estadual'), 'ISENTO');
    await user.type(campo('E-mail de faturamento'), 'financeiro@exemplo.invalid');
    await user.type(campo('Telefone de faturamento'), '(00) 0000-0000');
    await user.click(screen.getByRole('tab', { name: 'Proposta' }));
    expect((screen.getByRole('textbox', { name: 'Mensagem para o cliente (editável)' }) as HTMLTextAreaElement).value)
      .toContain('Cliente: Cliente Sintético\nRazão social: Empresa Fictícia de Testes Ltda\nCNPJ ou CPF: 00000000000000\nInscrição estadual: ISENTO');

    await user.click(screen.getByRole('button', { name: /Salvar pedido/ }));
    await waitFor(() => expect(s.chamadas.some(c => c.fn === 'salvar')).toBe(true));
    expect(s.chamadas.find(c => c.fn === 'salvar')!.data.pedido.faturamento).toEqual({
      razaoSocial: 'Empresa Fictícia de Testes Ltda', cnpj: '00000000000000', inscricaoEstadual: 'ISENTO',
      email: 'financeiro@exemplo.invalid', telefone: '(00) 0000-0000',
    });
    await abrirPedido(user, 1);
    await user.click(screen.getByRole('tab', { name: 'Pagamento' }));
    expect(campo('E-mail de faturamento').value).toBe('financeiro@exemplo.invalid');
    expect(campo('Telefone de faturamento').value).toBe('(00) 0000-0000');
  }, 15_000);

  it('gestor passa o pedido para outro responsável e a gravação leva a escolha', async () => {
    const user = userEvent.setup(); await montar('gestor');
    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    await escolher(user, 'Cliente / lead *', /Cliente Sintético/);
    await escolher(user, 'Modelo de PDV', /PDV Inicial/);
    expect(screen.getByRole('combobox', { name: 'Responsável pelo pedido' }).textContent).toContain('Mesmo do cliente (Vendedora Sintética)');
    await escolher(user, 'Responsável pelo pedido', 'Admin Sintético');
    await user.click(screen.getByRole('button', { name: /Salvar pedido/ }));
    await waitFor(() => expect(s.chamadas.some(c => c.fn === 'salvar')).toBe(true));
    expect(s.chamadas.find(c => c.fn === 'salvar')!.data.pedido.responsavelPedidoId).toBe(ADMIN);
  }, 15_000);

  it('vendedor vê o responsável do pedido, mas não troca', async () => {
    const user = userEvent.setup(); await montar('vendedor');
    await user.click(screen.getByRole('button', { name: /Novo pedido/ }));
    await escolher(user, 'Cliente / lead *', /Cliente Sintético/);
    expect((screen.getByRole('combobox', { name: 'Responsável pelo pedido' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('política de crédito: boleto sem aprovação só avisa ao confirmar; Financeiro aprova pelo pedido', async () => {
    s.primeiraCompra = true;
    const doc = inicial('rascunho');
    const p = semear('rascunho', { documento: { ...doc, pagamento: { ...doc.pagamento, forma: 'boleto', diasBoleto: ['28'] }, faturamento: { razaoSocial: 'Empresa Sintética Ltda', cnpj: '11.222.333/0001-81', inscricaoEstadual: 'ISENTO', email: 'fin@exemplo.invalid', telefone: '(00) 0000-0000' } } as Pedido });
    const user = userEvent.setup(); await montar('administrativo');
    await abrirPedido(user, p.numero);
    await user.click(screen.getByRole('tab', { name: 'Pagamento' }));
    const secao = await screen.findByRole('region', { name: 'Política de crédito' });
    await within(secao).findByText(/Primeira compra do cliente/);
    expect(within(secao).queryByText(/pedido mínimo/)).toBeNull();
    expect(within(secao).getByText('Boleto exige aprovação de crédito do Financeiro.')).toBeTruthy();
    expect(within(secao).queryByRole('button', { name: /Registrar exceção/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByText('Política de crédito (aviso): Boleto exige aprovação de crédito do Financeiro.')).toBeTruthy();
    expect((within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmar' }) as HTMLButtonElement).disabled).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    await user.click(await within(secao).findByRole('button', { name: 'Aprovar crédito (Financeiro)' }));
    await waitFor(() => expect(s.chamadas.find(c => c.fn === 'aprovar-credito')?.data).toMatchObject({ id: p.id, versao: 1, tipo: 'financeiro' }));
  });
});

describe('Editor do pedido · dentro do pop-up do lead', () => {
  const OUTRO_LEAD = '55555555-5555-4555-8555-555555555555';
  const OUTRO_VENDEDOR = '33333333-3333-4333-8333-333333333333';
  const AVISO = 'Só quem responde por este lead (ou a gestão) emite a proposta. Assuma o lead na ficha para enviar.';
  const lead = (responsavel_id: string | null = USER) => ({ id: LEAD, nome_empresa: 'Cliente Sintético', responsavel_id });
  async function abrirEditor(props: Partial<ComponentProps<typeof EditorPedido>> = {}, papel = 'vendedor') {
    s.papel = papel; const onSaved = vi.fn(); const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><EditorPedido contexto={await carregarTiraMimo()} atual={null} leadInicial={lead()} onClose={vi.fn()} onSaved={onSaved} refresh={vi.fn()} {...props} /></QueryClientProvider>);
    return onSaved;
  }
  const botao = (nome: string) => screen.getByRole('button', { name: nome }) as HTMLButtonElement;
  const cliente = () => screen.getByRole('combobox', { name: 'Cliente / lead *' }) as HTMLInputElement;
  const quantidade = () => within(screen.getByRole('table', { name: 'Itens do pedido' })).getByRole('textbox', { name: /Quantidade de DP001/ }) as HTMLInputElement;
  const salvos = () => s.chamadas.filter(c => c.fn === 'salvar').map(c => c.data);
  const pedidoDaVendedora = () => semear('rascunho', { documento: { ...inicial(), responsavelId: USER } });
  /** Liga a gravação do rascunho: chave do servidor falso e um armazenamento do navegador vazio. */
  function ligarRascunho() {
    const escopo = { empresaId: 'e', usuarioId: USER, papel: 'vendedor', pedidoRef: null }; const dados = new Map<string, string>();
    s.chaveRascunho = { ...escopo, chave: btoa('0'.repeat(32)) };
    vi.stubGlobal('localStorage', { getItem: (k: string) => dados.get(k) ?? null, setItem: (k: string, v: string) => { dados.set(k, v); }, removeItem: (k: string) => { dados.delete(k); } });
    limparRascunhosMemoria();
    return escopo;
  }
  afterEach(() => { vi.unstubAllGlobals(); });

  it('embutido: cliente travado no lead, sem Novo lead e sem voltar aos pedidos', async () => {
    await abrirEditor({ embutido: true });
    expect(cliente().value).toBe('Cliente Sintético');
    expect(cliente().disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Limpar cliente escolhido' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Novo lead' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Voltar aos pedidos' })).toBeNull();
  });

  it('sem as opções do pop-up a tela é a de sempre', async () => {
    await abrirEditor({ leadInicial: lead(OUTRO_VENDEDOR) });
    expect(cliente().disabled).toBe(false);
    expect(botao('Novo lead')).toBeTruthy();
    expect(botao('Voltar aos pedidos')).toBeTruthy();
    expect(botao('Salvar pedido').className).toContain('bg-primary');
    expect(screen.queryByRole('button', { name: 'Enviar proposta no chat' })).toBeNull();
    expect(screen.queryByText(AVISO)).toBeNull();
  });

  it('pedido novo: confere, salva e entrega o id a quem envia, sem chamar onSaved', async () => {
    const user = userEvent.setup(); const enviar = vi.fn(async () => {});
    const onSaved = await abrirEditor({ embutido: true, onEnviarNoChat: enviar });
    expect(botao('Enviar proposta no chat').className).toContain('bg-primary');
    expect(botao('Salvar pedido').className).not.toContain('bg-primary');
    await user.click(botao('Enviar proposta no chat'));
    expect((await screen.findAllByRole('alert'))[0]!.textContent).toBe('Selecione um lead e adicione itens.');
    expect(salvos()).toHaveLength(0);
    expect(enviar).not.toHaveBeenCalled();

    await user.type(quantidade(), '2');
    await user.click(botao('Enviar proposta no chat'));
    await waitFor(() => expect(enviar).toHaveBeenCalledTimes(1));
    expect(salvos()).toMatchObject([{ versao: 0, pedido: { leadId: LEAD, itens: [{ codigo: 'M001', quantidade: 2 }] } }]);
    expect(enviar).toHaveBeenCalledWith({ id: salvos()[0].id, novo: true });
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('pedido salvo: sem mudanças vai sem gravar de novo; com mudanças, grava antes', async () => {
    const user = userEvent.setup(); const p = pedidoDaVendedora(); const enviar = vi.fn(async () => {});
    const onSaved = await abrirEditor({ embutido: true, atual: p, onEnviarNoChat: enviar });
    await user.click(botao('Enviar proposta no chat'));
    await waitFor(() => expect(enviar).toHaveBeenCalledTimes(1));
    expect(salvos()).toHaveLength(0);

    await user.clear(quantidade());
    await user.type(quantidade(), '6');
    await user.click(botao('Enviar proposta no chat'));
    await waitFor(() => expect(enviar).toHaveBeenCalledTimes(2));
    expect(salvos()).toMatchObject([{ id: p.id, versao: 1 }]);
    // Sem gravar, leva a versão da tela: a janela recusa se outra pessoa mudou o pedido.
    expect(enviar.mock.calls).toEqual([[{ id: p.id, novo: false, versao: 1 }], [{ id: p.id, novo: false }]]);
    expect(onSaved).not.toHaveBeenCalled();

    // O resumo, que acompanha a rolagem, repete o botão.
    await user.click(botao('Enviar proposta no chat pelo resumo'));
    await waitFor(() => expect(enviar).toHaveBeenCalledTimes(3));
  });

  it('durante o envio o botão trava; a falha aparece no cabeçalho e ele volta', async () => {
    const user = userEvent.setup(); let falhar = (_: Error) => {};
    const enviar = vi.fn(() => new Promise<void>((_, rejeitar) => { falhar = rejeitar; }));
    await abrirEditor({ embutido: true, atual: pedidoDaVendedora(), onEnviarNoChat: enviar });
    await user.click(botao('Enviar proposta no chat'));
    expect(botao('Enviar proposta no chat').disabled).toBe(true);
    falhar(new Error('WhatsApp sintético desconectado.'));
    expect((await screen.findAllByRole('alert'))[0]!.textContent).toBe('WhatsApp sintético desconectado.');
    await waitFor(() => expect(botao('Enviar proposta no chat').disabled).toBe(false));
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it('sem gravação disponível não envia nem o pedido já salvo', async () => {
    await abrirEditor({ embutido: true, atual: pedidoDaVendedora(), contexto: { ...(await carregarTiraMimo()), disponivel: false }, onEnviarNoChat: vi.fn() });
    expect(botao('Enviar proposta no chat').disabled).toBe(true);
    expect(screen.queryByText(AVISO)).toBeNull();
  });

  it('só quem pode emitir a proposta envia: os demais vendedores leem o motivo e ainda salvam', async () => {
    for (const responsavel of [OUTRO_VENDEDOR, null]) {
      await abrirEditor({ embutido: true, leadInicial: lead(responsavel), onEnviarNoChat: vi.fn() });
      expect(botao('Enviar proposta no chat').disabled).toBe(true);
      expect(screen.getByText(AVISO)).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(botao('Salvar pedido').disabled).toBe(false);
      cleanup();
    }
    await abrirEditor({ embutido: true, leadInicial: lead(OUTRO_VENDEDOR), onEnviarNoChat: vi.fn() }, 'gestor');
    expect(botao('Enviar proposta no chat').disabled).toBe(false);
    expect(screen.queryByText(AVISO)).toBeNull();
  });

  it('o rascunho é de cada lead e, ao voltar, vale o responsável atual do lead', async () => {
    const escopo = ligarRascunho(); const user = userEvent.setup();
    await abrirEditor({ embutido: true, leadInicial: lead(null), onEnviarNoChat: vi.fn() });
    await user.type(quantidade(), '2');
    await screen.findByText('Rascunho salvo automaticamente neste navegador.');
    cleanup();

    // Pop-up de outro lead: começa vazio, sem pedir para conferir o rascunho do primeiro.
    await abrirEditor({ embutido: true, leadInicial: { ...lead(), id: OUTRO_LEAD, nome_empresa: 'Outro cliente sintético' } });
    await screen.findByRole('table', { name: 'Itens do pedido' });
    expect(cliente().value).toBe('Outro cliente sintético');
    expect(quantidade().value).toBe('');
    expect(screen.queryByText(/Há um rascunho anterior/)).toBeNull();
    cleanup();
    // A página do Tira-pedido segue com a vaga única: não oferece continuar o que é do pop-up.
    expect(temRascunhoPedido(escopo)).toBe(false);
    expect(temRascunhoPedido({ ...escopo, leadRef: LEAD })).toBe(true);

    // De volta ao primeiro, lido do navegador (sem a memória) e já com o lead assumido na ficha.
    limparRascunhosMemoria(); const enviar = vi.fn(async () => {});
    await abrirEditor({ embutido: true, onEnviarNoChat: enviar });
    await waitFor(() => expect(quantidade().value).toBe('2'));
    expect(botao('Enviar proposta no chat').disabled).toBe(false);
    // Enviado, o rascunho sai: o próximo pedido deste lead começa do zero.
    await user.click(botao('Enviar proposta no chat'));
    await waitFor(() => expect(enviar).toHaveBeenCalledTimes(1));
    expect(temRascunhoPedido({ ...escopo, leadRef: LEAD })).toBe(false);
  });

  it('pedido salvo com rascunho por conferir não vai ao chat até o vendedor decidir', async () => {
    ligarRascunho(); const user = userEvent.setup(); const p = pedidoDaVendedora();
    await abrirEditor({ embutido: true, atual: p, onEnviarNoChat: vi.fn() });
    await user.clear(quantidade());
    await user.type(quantidade(), '6');
    await screen.findByText('Rascunho salvo automaticamente neste navegador.');
    cleanup();

    // Outra pessoa salvou a versão 2 nesse meio-tempo.
    await abrirEditor({ embutido: true, atual: { ...p, versao: 2 }, onEnviarNoChat: vi.fn() });
    await screen.findByText(/Há um rascunho anterior/);
    expect(botao('Enviar proposta no chat').disabled).toBe(true);
    await user.click(botao('Recuperar para conferir'));
    expect(quantidade().value).toBe('6');
    expect(botao('Enviar proposta no chat').disabled).toBe(false);
  });
});
