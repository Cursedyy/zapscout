import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { conversaoPedidosMimo } from '@/lib/mimo-comercial-conversao.functions';
import { razao, type FiltroDashboard } from '@/lib/mimo-dashboard';
import { Button } from './ui/button';

const dia = (v: string) => v.split('-').reverse().join('/');
const pct = (v: number | null) => v === null ? '—' : `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const brl = (v: number | null) => v === null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function MimoConversaoPedidos({ filtro, midia }: {
  filtro: FiltroDashboard;
  midia?: { investimento: number | null; atualizando: boolean };
}) {
  const fn = useServerFn(conversaoPedidosMimo);
  const q = useQuery({ queryKey: ['mimo-conversao-pedidos', filtro], queryFn: () => fn({ data: filtro }), retry: false });
  // A failed refresh must not leave old conversion figures looking authoritative.
  const d = !q.isError && q.data?.disponivel ? q.data : null;
  const motivo = q.isPending ? 'Apurando pedidos…' : q.isError ? 'Pedidos não apurados. Tente novamente.'
    : q.data && !q.data.disponivel ? q.data.motivo : 'Apuração indisponível.';
  const investimento = midia?.atualizando ? null : midia?.investimento ?? null;
  const cac = d && investimento !== null && investimento > 0 ? razao(investimento, d.clientes) : null;

  return <section className="mt-6 space-y-3 border-y py-5">
    <h2 className="text-lg font-medium">Conversão pelo Tira-pedido · equipe comercial</h2>
    <p className="text-sm text-muted-foreground">Leads que entraram de {dia(filtro.inicio)} a {dia(filtro.fim)}, com pedidos confirmados pela primeira vez nesse mesmo período, no horário de São Paulo. Considera o estado atual do pedido. Fechamentos manuais e vendas antigas em planilha são acompanhados separadamente.</p>
    {midia && <dl aria-label="Indicadores oficiais do Tira-pedido" className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm"><dt>Taxa de conversão</dt><dd className="mt-1 text-2xl font-semibold text-primary">{pct(d?.taxa ?? null)}</dd><p className="mt-1 text-xs text-muted-foreground">{d ? `${d.clientes} clientes do Tira-pedido ÷ ${d.leads} leads` : motivo}</p></div>
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm"><dt>CAC de mídia</dt><dd className="mt-1 text-2xl font-semibold text-primary">{brl(cac)}</dd><p className="mt-1 text-xs text-muted-foreground">{!d ? motivo : midia.atualizando ? 'Atualizando investimento do período…' : investimento === null || investimento <= 0 ? 'Sem investimento Meta atribuível neste período e filtros.' : d.clientes === 0 ? 'Nenhum cliente do Tira-pedido neste período e filtros.' : 'Investimento Meta ÷ clientes do Tira-pedido'}</p></div>
    </dl>}
    {!d ? <p role={q.isError ? 'alert' : 'status'}>{motivo} {q.isError && <Button variant="link" onClick={() => void q.refetch()}>Tentar novamente</Button>}</p>
      : <dl className="grid gap-4 sm:grid-cols-3"><div><dt>Clientes convertidos / leads</dt><dd>{d.clientes} / {d.leads} · {pct(d.taxa)}</dd></div><div><dt>Pedidos confirmados</dt><dd>{d.pedidos} · {brl(d.valorConfirmado / 100)}</dd></div><div><dt>Valor em estados faturados</dt><dd>{brl(d.valorFaturado / 100)}</dd></div></dl>}
  </section>;
}
