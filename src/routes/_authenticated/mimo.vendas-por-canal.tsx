import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MimoCabecalho, MimoAviso, MimoSelo, mimoCartao } from "@/components/mimo-ui";
import { MimoCarregando } from "@/components/mimo-carregando";
import { CANAIS_POR_API, rotuloCanal } from "@/lib/mimo-vendas-canal";
import { consultarVendasPorCanal } from "@/lib/mimo-vendas-canal.functions";

export const Route = createFileRoute("/_authenticated/mimo/vendas-por-canal")({ component: VendasPorCanalPage });
const moeda = (v: number) => (v / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const hoje = new Date().toISOString().slice(0, 10);
const mes = `${hoje.slice(0, 7)}-01`;
function VendasPorCanalPage() {
  const fn = useServerFn(consultarVendasPorCanal);
  const [periodo, setPeriodo] = useState({ inicio: mes, fim: hoje });
  const [drill, setDrill] = useState<{ mes: string; canal: string } | null>(null);
  const q = useQuery({ queryKey: ["mimo-vendas-canal", periodo], queryFn: () => fn({ data: periodo }) });
  const clientes = drill ? q.data?.clientes.filter(([k]) => k.startsWith(`${drill.mes}|${drill.canal}|`)) ?? [] : [];
  return <section className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
    <MimoCabecalho faixa="Gestão" titulo="Vendas por canal" icon={BarChart3} descricao="Pedidos do painel contam como Tele vendas, por mês de criação (fora rascunhos, cancelados e amostras). Os demais canais entram por integração via API." />
    <div className={`${mimoCartao} flex flex-wrap items-end gap-3`}><label className="grid gap-1 text-sm">Início<Input type="date" value={periodo.inicio} onChange={e => setPeriodo(p => ({ ...p, inicio: e.target.value }))} /></label><label className="grid gap-1 text-sm">Fim<Input type="date" value={periodo.fim} onChange={e => setPeriodo(p => ({ ...p, fim: e.target.value }))} /></label><Button onClick={() => q.refetch()}>Consultar</Button></div>
    {q.isLoading && <MimoCarregando />}{q.isError && <MimoAviso tom="erro">{q.error instanceof Error ? q.error.message : "Não foi possível carregar."}</MimoAviso>}
    {q.data && <><div className="overflow-x-auto rounded-2xl border border-border bg-card"><Table><TableHeader><TableRow><TableHead>Mês</TableHead><TableHead>Canal</TableHead><TableHead>Pedidos</TableHead><TableHead>Valor</TableHead><TableHead>Clientes</TableHead></TableRow></TableHeader><TableBody>{q.data.meses.map(r => <TableRow key={`${r.mes}-${r.canal}`}><TableCell>{r.mes.slice(5)}/{r.mes.slice(0, 4)}</TableCell><TableCell>{rotuloCanal[r.canal]}</TableCell><TableCell>{r.pedidos}</TableCell><TableCell>{moeda(r.valor)}</TableCell><TableCell><Button variant="link" size="sm" onClick={() => setDrill({ mes: r.mes, canal: r.canal })}>Ver clientes</Button></TableCell></TableRow>)}</TableBody></Table></div>{drill && <div className={`${mimoCartao} space-y-3`}><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Clientes · {rotuloCanal[drill.canal as keyof typeof rotuloCanal]} · {drill.mes.slice(5)}/{drill.mes.slice(0, 4)}</h2><Button variant="outline" size="sm" onClick={() => setDrill(null)}>Fechar</Button></div><Table><TableHeader><TableRow><TableHead>Cliente</TableHead><TableHead>Pedidos</TableHead><TableHead>Valor</TableHead></TableRow></TableHeader><TableBody>{clientes.map(([key, c]) => <TableRow key={key}><TableCell>{c.cliente}</TableCell><TableCell>{c.pedidos}</TableCell><TableCell>{moeda(c.valor)}</TableCell></TableRow>)}</TableBody></Table>{!clientes.length && <p className="text-sm text-muted-foreground">Nenhum cliente no período.</p>}</div>}</>}
    <div className={`${mimoCartao} space-y-3`}><h2 className="text-lg font-semibold">Outros canais · integração via API</h2><p className="text-sm text-muted-foreground">Estes canais só recebem vendas pela integração do próprio canal; pedidos feitos no painel nunca entram aqui.</p><ul className="grid gap-2 sm:grid-cols-2">{CANAIS_POR_API.map(([canal, nome]) => <li key={canal} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm"><span>{nome}</span><MimoSelo>API não conectada</MimoSelo></li>)}</ul></div>
    <MimoAviso>Pedidos de amostra (modelo de PDV de amostra ou marcados no pedido) não somam nas vendas.</MimoAviso>
  </section>;
}
