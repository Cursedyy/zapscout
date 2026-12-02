import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Route } from '@/routes/mimo.pedido-publico';
import { carregarLinkPedidoMimo, enviarLinkPedidoMimo } from '@/lib/mimo-pedido-publico.functions';
export function PedidoPublicoMimo() {
  const { token } = Route.useSearch(); const carregar = useServerFn(carregarLinkPedidoMimo); const enviar = useServerFn(enviarLinkPedidoMimo); const [qtd, setQtd] = useState<Record<string, number>>({}); const [enviado, setEnviado] = useState(false); const q = useQuery({ queryKey: ['mimo-link-pedido', token], queryFn: () => carregar({ data: { token } }) });
  if (q.isPending) return <main className="mx-auto max-w-2xl p-8">Carregando seu catálogo…</main>;
  if (q.isError) return <main className="mx-auto max-w-2xl p-8"><h1 className="text-2xl font-bold">Link indisponível</h1><p className="mt-3">Este link é inválido, expirou ou já foi utilizado.</p></main>;
  if (enviado) return <main className="mx-auto max-w-2xl p-8"><h1 className="text-2xl font-bold">Recebemos seu pedido</h1><p className="mt-3">Vamos conferir e te chamar no WhatsApp.</p></main>;
  return <main className="mx-auto max-w-2xl space-y-6 p-6"><header><h1 className="text-3xl font-bold">Monte seu pedido</h1><p className="mt-2">Olá, {q.data.leadNome}. Escolha as quantidades:</p></header><div className="space-y-3">{q.data.catalogo.map((p) => <label className="flex items-center justify-between gap-4 rounded border p-4" key={p.codigo}><span><strong>{p.nome}</strong><small className="block">{p.unidade} · R$ {((p.preco ?? 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</small></span><input aria-label={`Quantidade de ${p.nome}`} type="number" min="0" max="1000" value={qtd[p.codigo] ?? 0} onChange={(e) => setQtd({ ...qtd, [p.codigo]: Number(e.target.value) })} className="w-24 rounded border p-2" /></label>)}</div><button className="rounded bg-primary px-5 py-3 text-primary-foreground" onClick={async () => { await enviar({ data: { token, quantidades: qtd } }); setEnviado(true); }}>Confirmar pedido</button></main>;
}
