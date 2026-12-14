// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { calcularDashboard } from '@/lib/mimo-dashboard';
import { calcularRetornoCampanhas } from '@/lib/mimo-retorno-campanhas';
const f = vi.hoisted(() => ({ dashboard: vi.fn(), conversao: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock('@/lib/mimo-comercial-conversao.functions', () => ({ conversaoPedidosMimo: f.conversao }));
vi.mock('@/lib/mimo-dashboard.functions', () => ({ dashboardMimo: f.dashboard, historicoMensalMimo: async () => ({ permitido: false }) }));
vi.mock('recharts', () => {
  const Container = ({ children }: any) => <div>{children}</div>;
  const Empty = () => null;
  return { ResponsiveContainer: Container, AreaChart: Container, Area: Empty, LineChart: Container, BarChart: Container, Line: Empty, Bar: Empty, XAxis: Empty, YAxis: Empty, Tooltip: Empty, CartesianGrid: Empty, Legend: Empty };
});
import { MimoDashboardPage } from './mimo-dashboard-page';
let qc: QueryClient;
let investimento: number | null;
beforeEach(() => {
  vi.resetAllMocks();
  investimento = 3200;
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  f.dashboard.mockImplementation(async ({ data }) => {
    const d = calcularDashboard(data, [], []);
    return { permitido: true, escopo: 'empresa', ...d, indicadores: { ...d.indicadores, investimento, leadsGerados: 748, novosClientes: 2, taxaConversao: 2 / 748 * 100, cacMidia: investimento === null ? null : investimento / 2 } };
  });
  f.conversao.mockResolvedValue({ disponivel: true, clientes: 32, leads: 748, taxa: 32 / 748 * 100, pedidos: 33, valorConfirmado: 5559490, valorFaturado: 0 });
});
afterEach(() => { cleanup(); qc.clear(); });
const renderPage = (papel: 'administrador' | 'gestor' | 'marketing' | 'lider_marketing' = 'administrador') => render(<QueryClientProvider client={qc}><MimoDashboardPage papel={papel}/></QueryClientProvider>);
const oficial = () => within(screen.getByLabelText('Indicadores oficiais do Tira-pedido'));
it.each(['administrador', 'gestor'] as const)('usa 32 clientes, não 2 registros manuais, para % e CAC de %s', async papel => {
  renderPage(papel);
  await waitFor(() => expect(oficial().getByText('4,3%')).toBeTruthy());
  expect(oficial().getByText(/100,00/)).toBeTruthy();
  expect(screen.queryByText(/Histórico legado/)).toBeNull();
  expect(screen.queryByText('0,3%')).toBeNull();
  const filtro = f.conversao.mock.calls.at(-1)![0].data;
  expect(f.dashboard).toHaveBeenLastCalledWith({ data: filtro });
  expect(screen.getByText(new RegExp(`Leads que entraram de ${filtro.inicio.split('-').reverse().join('/')}`))).toBeTruthy();
});
it.each([null, 0])('CAC fica indisponível sem investimento (%s)', async valor => {
  investimento = valor;
  renderPage();
  await waitFor(() => expect(oficial().getByText('4,3%')).toBeTruthy());
  expect(oficial().getByText('—')).toBeTruthy();
  expect(oficial().getByText(/Sem investimento Meta/)).toBeTruthy();
});
it.each(['erro', 'capacidade'])('não usa legado quando apuração falha: %s', async tipo => {
  if (tipo === 'erro') f.conversao.mockRejectedValue(new Error('Falha'));
  else f.conversao.mockResolvedValue({ disponivel: false, motivo: 'Capacidade comercial desativada.' });
  renderPage();
  await waitFor(() => expect(oficial().getAllByText(tipo === 'erro' ? /Pedidos não apurados/ : /Capacidade comercial desativada/)).toHaveLength(2));
  expect(oficial().getAllByText('—')).toHaveLength(2);
  expect(oficial().queryByText('0,3%')).toBeNull();
});
it('não divide por zero clientes', async () => {
  f.conversao.mockResolvedValue({ disponivel: true, clientes: 0, leads: 0, taxa: null, pedidos: 0, valorConfirmado: 0, valorFaturado: 0 });
  renderPage();
  await waitFor(() => expect(oficial().getByText(/Nenhum cliente do Tira-pedido/)).toBeTruthy());
  expect(oficial().getAllByText('—')).toHaveLength(2);
});
it.each(['marketing', 'lider_marketing'] as const)('não expõe indicadores do Tira-pedido para %s', async papel => {
  f.conversao.mockResolvedValue({ disponivel: false, motivo: 'A conversão de pedidos não está disponível para este cargo.' });
  renderPage(papel);
  expect(await screen.findByText(/não está disponível para este cargo/)).toBeTruthy();
  expect(screen.queryByLabelText('Indicadores oficiais do Tira-pedido')).toBeNull();
  expect(screen.queryByText('Pedidos confirmados')).toBeNull();
});
it('não mistura investimento anterior com a conversão ao trocar o período', async () => {
  renderPage();
  await waitFor(() => expect(oficial().getByText(/100,00/)).toBeTruthy());
  let resolver!: (v: unknown) => void;
  f.dashboard.mockImplementation(() => new Promise(resolve => { resolver = resolve; }));
  fireEvent.change(screen.getByLabelText('Início'), { target: { value: '2026-11-01' } });
  await waitFor(() => expect(oficial().getByText(/Atualizando investimento/)).toBeTruthy());
  expect(oficial().queryByText(/100,00/)).toBeNull();
  const data = f.dashboard.mock.calls.at(-1)![0].data;
  expect(f.conversao).toHaveBeenLastCalledWith({ data });
  const d = calcularDashboard(data, [], []);
  resolver({ permitido: true, escopo: 'empresa', ...d, indicadores: { ...d.indicadores, investimento: 6400 } });
  await waitFor(() => expect(oficial().getByText(/200,00/)).toBeTruthy());
});
it('mostra performance, qualidade e funil da campanha sem inferir dados ausentes', async () => {
  f.dashboard.mockImplementation(async ({ data }) => {
    const base = calcularDashboard(data, [], []);
    const inicio = `${data.inicio}T12:00:00Z`;
    const retorno = calcularRetornoCampanhas('empresa', data, [{
      id: 'm1', empresa_id: 'empresa', chave: 'm1', campanha_id: '10', conjunto_id: '20',
      anuncio_id: '30', campanha: 'Campanha verão', conjunto: 'Conjunto', anuncio: 'Anúncio',
      data_inicio: data.inicio, data_fim: data.inicio, investimento: 50, alcance: 1000,
      impressoes: 1500, leads_meta: 20,
    }], [{ id: 'l1', empresa_id: 'empresa', entrada_em: inicio, origem: 'whatsapp', qualificacao: 'qualificado' }],
    [{ id: 'p1', empresa_id: 'empresa', lead_id: 'l1', status: 'faturado', total: 120000, primeira_confirmacao: inicio }],
    [{ id: 'e1', empresa_id: 'empresa', lead_id: 'l1', direcao: 'recebida', contato_em: inicio, referencia_anuncio: { fonte: 'metadado_whatsapp', id: '30' } },
      { id: 'e2', empresa_id: 'empresa', lead_id: 'l1', direcao: 'enviada', contato_em: inicio, referencia_anuncio: null }]);
    return { permitido: true, escopo: 'empresa', ...base, retorno, avisoRetorno: null };
  });
  renderPage();
  const tabela = await screen.findByLabelText('Performance por campanha');
  expect(within(tabela).getByText('Campanha verão')).toBeTruthy();
  expect(within(tabela).getByText('WhatsApp: 1')).toBeTruthy();
  // O funil por campanha repetia as colunas desta tabela e saiu da tela (14/12/2026).
  for (const coluna of ['Alcance', 'Leads CRM', 'Qualificados', 'Triagem', 'Não qualificados', 'Atendidos', 'Pedidos'])
    expect(within(tabela).getByRole('columnheader', { name: coluna })).toBeTruthy();
});

vi.mock("./mimo-meta-conexao", () => ({ MimoMetaConexao: () => null }));
it('separa Tráfego pago e Tele-venda sem repetir os blocos', async () => {
  const pagina = (secao: 'trafego' | 'televenda') => render(<QueryClientProvider client={qc}><MimoDashboardPage papel="gestor" secao={secao}/></QueryClientProvider>);
  pagina('trafego');
  await waitFor(() => expect(screen.getByText('Investimento')).toBeTruthy());
  // Vai dentro de um bloco recolhido da página Tráfego pago, que já tem o título.
  expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  expect(screen.queryByText(/Histórico legado/)).toBeNull();
  cleanup();
  pagina('televenda');
  // Na gestão é só a análise dentro da página do Tele-venda: sem título próprio nem conversão repetida.
  expect(await screen.findByText('Como ler estes números')).toBeTruthy();
  expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  expect(screen.queryByLabelText('Indicadores oficiais do Tira-pedido')).toBeNull();
  expect(screen.queryByText('Investimento')).toBeNull();
});
