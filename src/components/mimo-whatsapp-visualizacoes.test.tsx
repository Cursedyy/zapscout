// @vitest-environment happy-dom
import { Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MimoLeadsPage } from './mimo-leads-page';

const api = vi.hoisted(() => ({
  parametro: undefined as string | undefined,
  listar: vi.fn(), abrir: vi.fn(), followups: vi.fn(), mensagens: vi.fn(), enviar: vi.fn(),
}));
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({ lead: api.parametro }),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/mimo/tira-pedido">{children}</a>,
}));
vi.mock('./mimo-leads-espera', () => ({ MimoLeadsEspera: () => null }));
vi.mock('@tanstack/react-start', () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock('@/lib/mimo-leads.functions', () => ({
  contextoLeadsMimo: async () => ({ usuarioId: 'equipe-teste', papel: 'vendedor', membros: [] }),
  listarLeadsMimo: api.listar,
  gravarLeadMimo: vi.fn(),
}));
vi.mock('@/lib/mimo-comercial.functions', () => ({
  abrirLeadComercialMimo: api.abrir,
  followupsMimo: api.followups,
  alterarFollowupMimo: vi.fn(),
}));
vi.mock('@/lib/mimo-whatsapp.functions', () => ({
  mensagensLeadWhatsAppMimo: api.mensagens,
  enviarMensagemLeadMimo: api.enviar,
}));
vi.mock('./mimo-lead-editor', () => ({
  Escolha: ({ label }: { label: string }) => <select aria-label={label} />,
  MimoLeadEditor: ({ abaInicial, etapaInicial }: { abaInicial?: string; etapaInicial?: string }) => (
    <div role="dialog">{[abaInicial, etapaInicial].filter(Boolean).join(' ')}</div>
  ),
}));

const primeiro = {
  id: 'lead-1', nome_empresa: 'Empório Teste', nome_contato: 'Cliente A', telefone: '5500000000001',
  etapa: 'novo', qualificacao: 'qualificado', perfil: 'emporio', origem: 'whatsapp',
  responsavel_id: null, observacoes: 'Quer consultar o mix.', ultimo_contato_whatsapp_em: null, orcamento_estimado: null,
};
const segundo = { ...primeiro, id: 'lead-2', nome_empresa: 'Mercado Teste', nome_contato: 'Cliente B',
  telefone: '5500000000002', etapa: 'em_negociacao', observacoes: 'Já recebeu o catálogo.' };
const foraDaPagina = { ...primeiro, id: 'lead-3', nome_empresa: 'Loja Teste', nome_contato: 'Cliente C', telefone: '5500000000003' };
let client: QueryClient;

function montar() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><Suspense fallback={null}><MimoLeadsPage /></Suspense></QueryClientProvider>);
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  api.listar.mockResolvedValue({ leads: [primeiro, segundo], total: 32 });
  api.abrir.mockImplementation(async ({ data: { id } }) => [primeiro, segundo, foraDaPagina].find(lead => lead.id === id));
  api.mensagens.mockImplementation(async ({ data: { leadId } }) => ({ mais: false, mensagens: [{
    id: leadId, texto: `Mensagem de ${leadId}`, direcao: 'recebida', contato_em: '2026-11-23T13:00:00Z',
  }] }));
  api.followups.mockResolvedValue({ disponivel: true, historico: [], itens: [{
    id: 'retorno', lead_id: foraDaPagina.id, observacao: 'Ligar para confirmar o pedido', responsavel_id: 'equipe-teste',
    estado: 'pendente', prazo: '2099-11-23T13:00:00Z',
  }] });
});

afterEach(() => {
  cleanup();
  client?.clear();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  api.parametro = undefined;
});

it('troca a visualização, mantém o lead selecionado e nunca reaproveita a conversa de outro contato', async () => {
  montar();
  fireEvent.click(await screen.findByRole('button', { name: /Empório Teste/ }));
  expect(await screen.findByText('Mensagem de lead-1')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Resposta rápida' }));

  fireEvent.click(screen.getByRole('button', { name: 'Funil comercial' }));
  expect(screen.getByText('Mensagem de lead-1')).toBeTruthy();
  expect(screen.getByLabelText<HTMLTextAreaElement>('Sua mensagem').value).toContain('primeiro pedido');
  fireEvent.click(screen.getByRole('button', { name: 'Fila de retornos' }));
  expect(await screen.findByText('Mensagem de lead-1')).toBeTruthy();
  expect(screen.getByLabelText<HTMLTextAreaElement>('Sua mensagem').value).toContain('primeiro pedido');
  fireEvent.click(screen.getByRole('button', { name: 'Funil comercial' }));
  const etapa = screen.getByRole('region', { name: 'Em negociação' });
  fireEvent.click(within(etapa).getByRole('button', { name: /Mercado Teste/ }));
  expect(await screen.findByText('Mensagem de lead-2')).toBeTruthy();
  expect(screen.queryByText('Mensagem de lead-1')).toBeNull();
  expect(screen.getByLabelText<HTMLTextAreaElement>('Sua mensagem').value).toBe('');
  expect(api.enviar).not.toHaveBeenCalled();
});

it('abre um retorno cujo lead está fora da página de resultados com a consulta autorizada', async () => {
  montar();
  await screen.findByRole('button', { name: /Empório Teste/ });
  fireEvent.click(screen.getByRole('button', { name: 'Fila de retornos' }));
  fireEvent.click(await screen.findByRole('button', { name: /Ligar para confirmar/ }));
  expect(await screen.findByText('Mensagem de lead-3')).toBeTruthy();
  expect(api.abrir).toHaveBeenCalledWith(expect.objectContaining({ data: { id: foraDaPagina.id } }));
  fireEvent.click(screen.getByRole('button', { name: /^Follow-ups$/ }));
  expect(screen.getByRole('dialog').textContent).toBe('followups');
});

it('abre o chat a partir do link da fila de leads', async () => {
  api.parametro = foraDaPagina.id;
  montar();
  expect(await screen.findByText('Mensagem de lead-3')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Cliente C' })).toBeTruthy();
});

it('abre e fecha os filtros da lista pelo botão', async () => {
  montar();
  const filtros = await screen.findByRole('button', { name: 'Filtros' });
  expect(filtros.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('combobox', { name: 'Etapa' })).toBeNull();

  fireEvent.click(filtros);
  expect(filtros.getAttribute('aria-expanded')).toBe('true');
  const etapa = screen.getByRole('combobox', { name: 'Etapa' });
  expect(document.getElementById(filtros.getAttribute('aria-controls')!)?.contains(etapa)).toBe(true);

  fireEvent.click(filtros);
  expect(filtros.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('combobox', { name: 'Etapa' })).toBeNull();
});

it('avisa no botão que há filtro do painel ligado sem mudar o texto visível', async () => {
  montar();
  const filtros = await screen.findByRole('button', { name: 'Filtros' });
  // A busca e este botão já aparecem na tela: não acendem o aviso.
  fireEvent.change(screen.getByLabelText('Pesquisar leads'), { target: { value: 'Empório' } });
  fireEvent.click(screen.getByRole('button', { name: 'Qualificados sem proposta' }));
  expect(filtros.textContent).toBe('Filtros');
  expect(filtros.querySelector('span')).toBeNull();

  fireEvent.click(filtros);
  fireEvent.change(screen.getByLabelText('Entrada de'), { target: { value: '2026-12-01' } });
  expect(screen.getByRole('button', { name: 'Filtros · ativos' })).toBe(filtros);
  expect(filtros.querySelector('span[aria-hidden="true"]')).toBeTruthy();
  const visivel = filtros.cloneNode(true) as HTMLElement;
  visivel.querySelectorAll('.sr-only').forEach(texto => texto.remove());
  expect(visivel.textContent).toBe('Filtros');
});

it('fecha e reabre a ficha sem perder a conversa e leva a etapa escolhida ao cadastro', async () => {
  montar();
  fireEvent.click(await screen.findByRole('button', { name: /Empório Teste/ }));
  await screen.findByText('Mensagem de lead-1');
  fireEvent.change(screen.getByLabelText('Sua mensagem'), { target: { value: 'Rascunho' } });
  const alternar = screen.getByRole('button', { name: 'Fechar ficha' });
  expect(alternar.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(alternar);
  expect(screen.getByRole('button', { name: 'Ver ficha' }).getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: 'Ver ficha' }));
  expect(screen.getByLabelText<HTMLTextAreaElement>('Sua mensagem').value).toBe('Rascunho');

  fireEvent.click(screen.getByRole('button', { name: 'Perdido' }));
  expect((await screen.findByRole('dialog')).textContent).toBe('cadastro perdido');
});

it('a etapa que demora a responder não troca um cadastro aberto nesse meio tempo', async () => {
  montar();
  fireEvent.click(await screen.findByRole('button', { name: /Empório Teste/ }));
  await screen.findByText('Mensagem de lead-1');
  let responder!: (lead: typeof primeiro) => void;
  api.abrir.mockImplementation(() => new Promise(resolve => { responder = resolve; }));
  fireEvent.click(screen.getByRole('button', { name: 'Perdido' }));
  await waitFor(() => expect(responder).toBeDefined());
  fireEvent.click(screen.getByRole('button', { name: 'Novo lead' }));
  expect(screen.getByRole('dialog').textContent).toBe('');
  await act(async () => responder(primeiro));
  expect(screen.getByRole('dialog').textContent).toBe('');
});
