import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { AlertTriangle, Info, Loader2, LayoutDashboard } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@/components/ui/table';
import { dashboardMimo } from '@/lib/mimo-dashboard.functions';
import type { PapelMimo } from '@/lib/mimo-acesso';
import { ORIGENS, PERFIS } from '@/lib/mimo-leads';
import { periodoInicialMimo } from '@/lib/mimo-periodo';
import { MimoConversaoPedidos } from './mimo-conversao-pedidos';
import { MimoEvolucaoClientes } from './mimo-evolucao-clientes';
import { MimoRetornoCodigos } from './mimo-retorno-codigos';
import { MimoSituacaoLeads } from './mimo-situacao-leads';
import { MimoMetaConexao } from './mimo-meta-conexao';

const VAZIO = '—';
const brl = (v: number | null) => (v === null ? VAZIO : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const brlCentavos = (v: number | null) => brl(v === null ? null : v / 100);
const pct = (v: number | null) => (v === null ? VAZIO : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const num = (v: number | null) => (v === null ? VAZIO : v.toLocaleString('pt-BR'));
const dia = (v: string) => v.split('-').reverse().join('/');
const origens = (valores: Record<string, number> | null) => valores === null ? VAZIO : Object.entries(valores)
  .sort((a, b) => b[1] - a[1])
  .map(([origem, total]) => `${ORIGENS[origem as keyof typeof ORIGENS] ?? (origem === 'nao_informada' ? 'Não informada' : origem)}: ${num(total)}`)
  .join(' · ') || VAZIO;

export function MimoDashboardPage({ papel }: { papel?: PapelMimo }) {
  const fn = useServerFn(dashboardMimo);
  const [filtro, setFiltro] = useState<{ inicio: string; fim: string; campanha: string; origem: '' | keyof typeof ORIGENS }>(() => periodoInicialMimo(30));
  const valido = filtro.inicio && filtro.fim && filtro.inicio <= filtro.fim && (Date.parse(filtro.fim) - Date.parse(filtro.inicio)) / 86400000 <= 366;
  const q = useQuery({ queryKey: ['mimo-dashboard', filtro], queryFn: () => fn({ data: filtro }), enabled: !!valido && papel !== 'administrativo', placeholderData: keepPreviousData, staleTime: 60_000 });
  const set = (k: keyof typeof filtro, v: string) => setFiltro(p => ({ ...p, [k]: v }));
  const d = q.data;
  const pessoal = d?.permitido && d.escopo === 'pessoal';
  const gestao = !pessoal && (papel === 'administrador' || papel === 'gestor');
  const campanhasRetorno = d?.permitido && d.retorno
    ? d.retorno.campanhas.filter(c => !filtro.campanha || c.campanha === filtro.campanha)
    : [];

  if (papel === 'administrativo' || (d && !d.permitido)) return <section className="px-4 py-6 md:px-8 md:py-8"><h1 className="text-2xl font-semibold">Dashboard</h1>
    <p className="mt-3 text-sm text-muted-foreground">Seu cargo não tem acesso ao dashboard da MiMo.</p></section>;

  const i = d?.permitido ? d.indicadores : null;
  const cards: [string, string, string][] = i ? pessoal ? [
    ['Meus leads', num(i.leadsGerados), 'Leads atribuídos a você que entraram no período'],
    ['Qualificados', num(i.qualificados), 'Seus leads qualificados'],
    ['Taxa de qualificação', pct(i.taxaQualificacao), 'Qualificados ÷ seus leads'],
    ['Taxa de conversão', pct(i.taxaConversao), 'Pedidos fechados ÷ seus leads'],
    ['Pedidos fechados', num(i.novosClientes), 'Seus pedidos fechados até o fim do período'],
    ['Valor dos pedidos', brl(i.receita), 'Valor registrado nos seus leads do CRM'],
  ] : [
    ['Investimento', brl(i.investimento), 'Soma do Meta Ads importado'],
    ['Leads gerados', num(i.leadsGerados), 'Leads únicos no CRM MiMo'],
    ['CPL', brl(i.cpl), 'Investimento ÷ leads gerados'],
    ['Taxa de qualificação', pct(i.taxaQualificacao), `${num(i.qualificados)} qualificados ÷ leads gerados`],
    ['CPQL', brl(i.cpql), 'Investimento ÷ leads qualificados'],
    ['Taxa de conversão', pct(i.taxaConversao), `${num(i.novosClientes)} novos clientes ÷ leads gerados`],
    ['CAC de mídia', brl(i.cacMidia), 'Só investimento em anúncios ÷ novos clientes'],
    ['Pedidos fechados', brl(i.receita), `${num(i.novosClientes)} pedidos no período`],
  ] : [];

  return <section className="px-4 py-6 md:px-8 md:py-8">
    <header><p className="text-xs uppercase text-muted-foreground">Comercial MiMo</p><h1 className="mt-1 text-2xl font-semibold">{pessoal ? 'Meu histórico de estatísticas' : 'Dashboard'}</h1>
      <p className="mt-2 text-sm text-muted-foreground">Período: {valido ? `${dia(filtro.inicio)} a ${dia(filtro.fim)}` : 'inválido'} · {pessoal ? 'Seus leads, qualificações e pedidos do CRM MiMo.' : 'Fontes: leads, qualificação e pedidos do CRM MiMo; investimento do Meta Ads importado.'}</p>{pessoal && <p className="mt-2 text-sm text-muted-foreground">Escolha as datas para consultar seu histórico. Os indicadores consideram os leads atualmente atribuídos a você.</p>}</header>

    <div className="mt-6 grid gap-3 border-y border-border py-4 sm:grid-cols-2 lg:grid-cols-4">
      <div><Label htmlFor="d-ini">Início</Label><Input id="d-ini" type="date" value={filtro.inicio} max={filtro.fim} onChange={e => set('inicio', e.target.value)} /></div>
      <div><Label htmlFor="d-fim">Fim</Label><Input id="d-fim" type="date" value={filtro.fim} min={filtro.inicio} onChange={e => set('fim', e.target.value)} /></div>
      <div><Label>Campanha</Label><Select value={filtro.campanha || '__todas'} onValueChange={v => set('campanha', v === '__todas' ? '' : v)}>
        <SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="__todas">Todas</SelectItem>
          {d?.permitido && d.porCampanha.map(c => <SelectItem key={c.campanha} value={c.campanha}>{c.campanha}</SelectItem>)}
          {filtro.campanha && !(d?.permitido && d.porCampanha.some(c => c.campanha === filtro.campanha)) && <SelectItem value={filtro.campanha}>{filtro.campanha}</SelectItem>}
        </SelectContent></Select></div>
      <div><Label>Origem</Label><Select value={filtro.origem || '__todas'} onValueChange={v => set('origem', v === '__todas' ? '' : v)}>
        <SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="__todas">Todas</SelectItem>
          {Object.entries(ORIGENS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select></div>
    </div>

    {!valido && <p role="alert" className="mt-4 text-sm text-destructive">Escolha um período válido de até 1 ano.</p>}
    {q.isFetching && !q.isLoading && <p role="status" className="mt-4 text-sm text-muted-foreground">Atualizando indicadores…</p>}
    {q.isError && <p role="alert" className="mt-4 text-sm text-destructive">{q.error instanceof Error ? q.error.message : 'Não foi possível carregar.'}</p>}
    {q.isLoading && <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando indicadores…</p>}

    {d?.permitido && <>
      {valido && <MimoEvolucaoClientes dias={d.evolucaoClientes}/>}
      {valido&&<MimoConversaoPedidos filtro={filtro} midia={gestao ? { investimento: q.isError ? null : d.indicadores.investimento, atualizando: q.isPlaceholderData } : undefined}/>}
      {!gestao && <h2 className="mt-6 font-medium">Histórico legado do CRM · não somado aos pedidos canônicos</h2>}
      <dl className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(gestao ? cards.slice(0, 5) : cards).map(([t, v, s]) => <div key={t} className="rounded-xl border border-border bg-card p-4 shadow-sm"><dt className="text-sm text-muted-foreground">{t}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums text-primary">{v}</dd><p className="mt-1 text-xs text-muted-foreground">{s}</p></div>)}
      </dl>
      {gestao && <details className="mt-6 rounded-xl border border-border p-4">
        <summary className="cursor-pointer font-medium">Histórico legado do CRM · fechamentos manuais</summary>
        <p className="mt-2 text-sm text-muted-foreground">Somente histórico. Estes registros não compõem a conversão nem o CAC oficiais do Tira-pedido.</p>
        <dl className="mt-4 grid gap-3 sm:grid-cols-3">{cards.slice(5).map(([t, v, s]) => <div key={t}><dt className="text-sm text-muted-foreground">{t} (histórico)</dt><dd className="mt-1 text-xl tabular-nums">{v}</dd><p className="mt-1 text-xs text-muted-foreground">{s}</p></div>)}</dl>
      </details>}

      <ul className="mt-4 space-y-1 text-sm text-muted-foreground">
        {!pessoal && <li className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0" />CAC de mídia considera apenas o investimento em anúncios; outros custos de aquisição não estão cadastrados.</li>}
        <li className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0" />Os indicadores usam os leads que entraram no período; pedidos fechados depois do fim não contam.</li>
        {d.avisos.leadsMeta !== null && <li className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0" />O Meta informou {num(d.avisos.leadsMeta)} leads no período. Esse número é só referência e não é somado ao CRM.</li>}
        {!pessoal && !d.avisos.investimentoAplicavel && <li className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Com essa origem não há investimento atribuível; CPL, CPQL e CAC ficam em branco.</li>}
        {!pessoal && d.avisos.investimentoAplicavel && d.avisos.semMeta && <li className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Nenhum dado do Meta Ads importado para este período.</li>}
        {d.avisos.metaParciais > 0 && <li className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{d.avisos.metaParciais} linha(s) do Meta cobrem datas fora do período e ficaram de fora. Importe o relatório por dia para mais precisão.</li>}
        {(d.avisos.leadsMetaSemCampanha > 0 || d.avisos.clientesSemCampanha > 0) && <li className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Sem campanha informada: {d.avisos.leadsMetaSemCampanha} lead(s) do Meta e {d.avisos.clientesSemCampanha} cliente(s). Eles não aparecem na comparação por campanha.</li>}
      </ul>

      {d.indicadores.leadsGerados === 0 && d.avisos.semMeta && !d.retorno?.campanhas.length && !d.avisoRetorno ? <div className="mt-8 flex flex-col items-center rounded-xl border border-dashed border-border bg-card py-12 text-center shadow-sm"><LayoutDashboard className="h-8 w-8 text-primary" />
        <p className="mt-3 font-medium">Ainda não há dados neste período</p><p className="mt-1 text-sm text-muted-foreground">{pessoal ? 'Nenhum lead atribuído a você entrou neste período. Altere as datas para consultar seu histórico.' : 'Cadastre leads em Leads ou importe um relatório em Meta Ads.'}</p></div> : <>
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <figure><figcaption className="mb-2 font-medium">Evolução por {d.granularidade === 'mes' ? 'mês' : 'dia'}</figcaption><div className="h-72">
            <ResponsiveContainer><LineChart data={d.serie}><CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
              <XAxis dataKey="periodo" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} tickFormatter={v => (v.length === 10 ? dia(v).slice(0, 5) : v.split('-').reverse().join('/'))} />
              {!pessoal && <YAxis yAxisId="r" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />}<YAxis yAxisId="q" orientation="right" allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
              <Tooltip formatter={(v: number, n: string) => (n === 'Investimento' ? brl(v) : num(v))} /><Legend />
              {!pessoal && <Line yAxisId="r" dataKey="investimento" name="Investimento" stroke="var(--primary)" dot={false} />}
              <Line yAxisId="q" dataKey="leads" name="Leads" stroke="var(--chart-2, var(--foreground))" dot={false} />
              <Line yAxisId="q" dataKey="pedidos" name="Pedidos fechados" stroke="var(--chart-3, var(--muted-foreground))" dot={false} />
            </LineChart></ResponsiveContainer></div></figure>
          <figure><figcaption className="mb-2 font-medium">Leads por perfil</figcaption>{d.leadsPorPerfil.length ? <div className="h-72">
            <ResponsiveContainer><BarChart data={d.leadsPorPerfil.map(p => ({ ...p, nome: PERFIS[p.perfil as keyof typeof PERFIS] ?? p.perfil }))} layout="vertical" margin={{ left: 20 }}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" /><XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
              <YAxis type="category" dataKey="nome" width={100} tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }} /><Tooltip /><Bar dataKey="total" name="Leads" fill="var(--primary)" />
            </BarChart></ResponsiveContainer></div> : <p className="text-sm text-muted-foreground">Nenhum lead no período.</p>}</figure>
        </div>

        <h2 className="mt-8 font-medium">{pessoal ? 'Comparação por campanha' : 'Retorno por campanha'}</h2>
        {pessoal ? (d.porCampanha.length ? <div className="mt-2 overflow-x-auto"><Table><TableHeader><TableRow>{['Campanha', 'Leads', 'Qualificados', 'Clientes'].map(h => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader><TableBody>{d.porCampanha.map(c => <TableRow key={c.campanha}><TableCell className="font-medium">{c.campanha}</TableCell><TableCell>{num(c.leads)}</TableCell><TableCell>{num(c.qualificados)}</TableCell><TableCell>{num(c.clientes)}</TableCell></TableRow>)}</TableBody></Table><p className="mt-2 text-xs text-muted-foreground">Campanhas registradas nos seus leads.</p></div> : <p className="mt-2 text-sm text-muted-foreground">Sem campanhas no período.</p>)
          : d.avisoRetorno ? <p role="alert" className="mt-2 text-sm text-destructive">{d.avisoRetorno}</p>
          : d.retorno?.campanhas.length ? <div className="mt-2 overflow-x-auto"><Table aria-label="Performance por campanha"><TableHeader><TableRow>{['Campanha', 'Alcance', 'Impressões', 'Investimento', 'Leads Meta', 'Leads CRM', 'Origem dos leads', 'Qualificados', 'Triagem', 'Não qualificados', 'Atendidos', 'Pedidos', 'Valor', 'CAC'].map(h => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader><TableBody>{campanhasRetorno.map(c => <TableRow key={c.identidade}><TableCell className="font-medium">{c.campanha}<span className="block text-xs font-normal text-muted-foreground">{c.campanhaId ? `ID ${c.campanhaId}` : 'Sem ID estável'}</span></TableCell><TableCell>{num(c.alcance)}</TableCell><TableCell>{num(c.impressoes)}</TableCell><TableCell>{brlCentavos(c.investimento)}</TableCell><TableCell>{num(c.leadsMeta)}</TableCell><TableCell>{num(c.leadsCrm)}</TableCell><TableCell className="min-w-56 text-xs">{origens(c.origens)}</TableCell><TableCell>{num(c.qualificados)}</TableCell><TableCell>{num(c.emTriagem)}</TableCell><TableCell>{num(c.naoQualificados)}</TableCell><TableCell>{num(c.atendidos)}</TableCell><TableCell>{num(c.pedidosFechados)}</TableCell><TableCell>{brlCentavos(c.receitaAtribuida)}</TableCell><TableCell>{brlCentavos(c.cac)}</TableCell></TableRow>)}</TableBody></Table><p className="mt-2 text-xs text-muted-foreground">Atribuição somente pelo ID exato do anúncio preservado no contato autenticado do WhatsApp e no CSV da Meta. Nomes e UTMs não criam vínculo. Alcance e impressões são as somas informadas pelo relatório importado.</p></div> : <p role="alert" className="mt-2 flex gap-2 text-sm text-amber-700 dark:text-amber-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Relatório Meta Ads ausente para este período. Importe o relatório para ver alcance, impressões e investimento; esses dados não são tratados como zero.</p>}
        {!pessoal && campanhasRetorno.length > 0 && <section aria-label="Funil da jornada por campanha" className="mt-8"><h2 className="font-medium">Funil da jornada por campanha</h2><div className="mt-3 grid gap-4 xl:grid-cols-2">{campanhasRetorno.map(c => <article key={c.identidade} className="rounded-xl border border-border bg-card p-4"><h3 className="font-medium">{c.campanha}</h3><ol className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">{[['Alcance', c.alcance], ['Leads', c.leadsCrm], ['Qualificados', c.qualificados], ['Atendimento', c.atendidos], ['Pedidos', c.pedidosFechados]].map(([rotulo, valor], indice) => <li key={String(rotulo)} className="relative rounded-lg bg-muted/50 p-3 text-center"><span className="block text-xs text-muted-foreground">{rotulo}</span><strong className="mt-1 block text-lg tabular-nums">{num(valor as number | null)}</strong>{indice < 4 && <span aria-hidden="true" className="absolute -right-2 top-1/2 z-10 hidden -translate-y-1/2 text-muted-foreground sm:block">›</span>}</li>)}</ol><p className="mt-2 text-xs text-muted-foreground">Triagem: {num(c.emTriagem)} · Não qualificados: {num(c.naoQualificados)}</p></article>)}</div></section>}
        {!pessoal && d.retorno && <div className="mt-4 rounded-xl border border-border bg-card p-4"><h3 className="font-medium">Não atribuídos</h3><p className="mt-1 text-sm text-muted-foreground">Chave ausente, fora do período, não encontrada ou ambígua nunca é estimada por nome.</p><dl className="mt-3 grid gap-3 sm:grid-cols-4">{[['Leads CRM', num(d.retorno.naoAtribuidos.leads)], ['Pedidos', num(d.retorno.naoAtribuidos.pedidos)], ['Faturamento', brlCentavos(d.retorno.naoAtribuidos.receitaFaturada)], ['Chaves ambíguas', num(d.retorno.naoAtribuidos.leadsAmbiguos)]].map(([t, v]) => <div key={t}><dt className="text-xs text-muted-foreground">{t}</dt><dd className="text-lg font-semibold">{v}</dd></div>)}</dl></div>}
        {!pessoal && <MimoMetaConexao />}
        {!pessoal && d.retorno && <MimoRetornoCodigos dados={d.retorno.porCodigo} />}
        {!pessoal && d.retorno && <MimoSituacaoLeads dados={d.retorno.situacoes} comPedidos={d.retorno.situacoesComPedidos} />}
      </>}
    </>}
  </section>;
}
