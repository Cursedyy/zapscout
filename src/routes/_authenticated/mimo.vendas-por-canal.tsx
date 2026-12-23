import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MimoCabecalho, MimoAviso, MimoRecolhivel, MimoSelo, mimoCartao } from "@/components/mimo-ui";
import { MimoCarregando } from "@/components/mimo-carregando";
import {
  CANAIS_POR_API,
  CANAIS_VENDEDOR_OMIE,
  CANAIS_VIA_OMIE,
  CANAIS_DO_PAINEL,
  agregarNotasOmiePorCanal,
  ehCanalVendedorOmie,
  juntarLinhasCanal,
  rotuloCanal,
  type CanalVenda,
  type CanalVendedorOmie,
} from "@/lib/mimo-vendas-canal";
import { consultarCanaisVendedoresOmie, consultarVendasEcommerce, consultarVendasOmiePorCanal, consultarVendasPorCanal, definirCanalVendedorOmie } from "@/lib/mimo-vendas-canal.functions";

export const Route = createFileRoute("/_authenticated/mimo/vendas-por-canal")({ component: VendasPorCanalPage });
const moeda = (v: number) => (v / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const nfs = (n: number) => `${n} ${n === 1 ? "NF" : "NFs"}`;
const hoje = new Date().toISOString().slice(0, 10);
const mes = `${hoje.slice(0, 7)}-01`;
const origem = (canal: CanalVenda) => (CANAIS_DO_PAINEL.includes(canal) ? "Painel" : canal === "ecommerce" ? "Loja (API)" : "Omie (NF)");

function VendasPorCanalPage() {
  const fn = useServerFn(consultarVendasPorCanal);
  const fnOmie = useServerFn(consultarVendasOmiePorCanal);
  const salvarCanal = useServerFn(definirCanalVendedorOmie);
  const fnCanais = useServerFn(consultarCanaisVendedoresOmie);
  const fnEcommerce = useServerFn(consultarVendasEcommerce);
  const queryClient = useQueryClient();
  const [periodo, setPeriodo] = useState({ inicio: mes, fim: hoje });
  const [drill, setDrill] = useState<{ mes: string; canal: CanalVenda } | null>(null);
  const q = useQuery({ queryKey: ["mimo-vendas-canal", periodo], queryFn: () => fn({ data: periodo }) });
  // Repetir a mesma consulta em sequência faz o Omie bloquear por "consumo redundante": cache de 5 min.
  const qo = useQuery({ queryKey: ["mimo-vendas-canal-omie", periodo], queryFn: () => fnOmie({ data: periodo }), staleTime: 10 * 60_000, retry: false, refetchOnWindowFocus: false });
  // O canal dos vendedores vem só do banco: gravar um canal relê isto, nunca o Omie.
  const qe = useQuery({ queryKey: ["mimo-vendas-canal-ecommerce", periodo], queryFn: () => fnEcommerce({ data: periodo }), staleTime: 5 * 60_000, retry: false, refetchOnWindowFocus: false });
  const shopify = qe.data?.shopify;
  const qc = useQuery({ queryKey: ["mimo-vendas-canal-vendedores"], queryFn: () => fnCanais() });
  const salvar = useMutation({
    mutationFn: (v: { vendedor: number; nome: string; canal: CanalVendedorOmie | null }) => salvarCanal({ data: v }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["mimo-vendas-canal-vendedores"] }),
  });
  const bruto = qo.data?.disponivel ? qo.data : null;
  const migracaoPendente = !!qc.data?.pendente;
  const omie = useMemo(() => {
    if (!bruto || !qc.data) return null;
    const mapa = new Map(qc.data.canais);
    // Enquanto grava, a tela já mostra o canal escolhido.
    if (salvar.isPending && salvar.variables) {
      if (salvar.variables.canal) mapa.set(salvar.variables.vendedor, salvar.variables.canal);
      else mapa.delete(salvar.variables.vendedor);
    }
    return { ...agregarNotasOmiePorCanal(bruto.notas, mapa, bruto.vendedores), parciaisSemValor: bruto.parciaisSemValor, migracaoPendente };
  }, [bruto, qc.data, salvar.isPending, salvar.variables, migracaoPendente]);
  const meses = juntarLinhasCanal(q.data?.meses ?? [], omie?.meses ?? [], qe.data?.meses ?? []);
  const todosClientes = [...(q.data?.clientes ?? []), ...(omie?.clientes ?? []), ...(qe.data?.clientes ?? [])];
  const clientes = drill ? todosClientes.filter(([k]) => k.startsWith(`${drill.mes}|${drill.canal}|`)).sort((a, b) => b[1].valor - a[1].valor) : [];
  const omieConectado = !!omie && !omie.migracaoPendente;
  const seloCanal = (canal: CanalVenda) => {
    if (canal === "ecommerce") {
      if (shopify?.conectada && shopify.erro === null) return <MimoSelo tom="ativo">Conectado · Shopify</MimoSelo>;
      if (shopify?.conectada) return <MimoSelo tom="atencao">Shopify com erro</MimoSelo>;
      if (qe.isLoading) return <MimoSelo>Consultando a loja…</MimoSelo>;
      return <MimoSelo tom="atencao">Falta conectar a Shopify</MimoSelo>;
    }
    if (!CANAIS_VIA_OMIE.includes(canal)) return <MimoSelo>API não conectada</MimoSelo>;
    if (omieConectado) return <MimoSelo tom="ativo">Conectado · Omie</MimoSelo>;
    if (omie?.migracaoPendente) return <MimoSelo tom="atencao">Falta aplicar a migração 0082</MimoSelo>;
    if (qo.isLoading) return <MimoSelo>Consultando o Omie…</MimoSelo>;
    return <MimoSelo tom="atencao">Omie indisponível</MimoSelo>;
  };

  return <section className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
    <MimoCabecalho faixa="Dashboard" titulo="Vendas por canal" icon={BarChart3} descricao="Quanto cada canal vendeu por mês, sem frete e sem amostras." />
    <div className={`${mimoCartao} flex flex-wrap items-end gap-3`}><label className="grid gap-1 text-sm">Início<Input type="date" value={periodo.inicio} onChange={e => setPeriodo(p => ({ ...p, inicio: e.target.value }))} /></label><label className="grid gap-1 text-sm">Fim<Input type="date" value={periodo.fim} onChange={e => setPeriodo(p => ({ ...p, fim: e.target.value }))} /></label><Button onClick={() => { q.refetch(); qo.refetch(); qe.refetch(); }}>Consultar</Button></div>
    {q.isLoading && <MimoCarregando />}{q.isError && <MimoAviso tom="erro">{q.error instanceof Error ? q.error.message : "Não foi possível carregar."}</MimoAviso>}
    {qo.isLoading && <MimoAviso>Consultando as NFs do Omie (venda direta e indireta)…</MimoAviso>}
    {qc.isError && <MimoAviso tom="erro">Não foi possível carregar o canal dos vendedores do Omie.</MimoAviso>}
    {qe.isError && <MimoAviso tom="erro">E-commerce: {qe.error instanceof Error ? qe.error.message : "não foi possível consultar."}</MimoAviso>}
    {shopify?.conectada && shopify.erro && <MimoAviso tom="atencao">Shopify: {shopify.erro}</MimoAviso>}
    {shopify && !shopify.conectada && <MimoAviso tom="atencao">E-commerce: a Shopify ainda não está conectada; aparecem só os pedidos antigos da Nuvem Shop. Cadastre os segredos MIMO_SHOPIFY_LOJA e MIMO_SHOPIFY_CLIENT_ID + MIMO_SHOPIFY_CLIENT_SECRET (ou MIMO_SHOPIFY_TOKEN).</MimoAviso>}
    {qo.isError && <MimoAviso tom="erro">Omie: {qo.error instanceof Error ? qo.error.message : "não foi possível consultar."}</MimoAviso>}
    {qo.data && !qo.data.disponivel && <MimoAviso tom="atencao">Omie: {qo.data.mensagem}</MimoAviso>}
    {omie?.migracaoPendente && <MimoAviso tom="atencao">Falta aplicar a migração 0082 no banco: sem ela não dá para salvar o canal dos vendedores, e todas as NFs do Omie aparecem em “Sem canal”.</MimoAviso>}
    {q.data && <><div className="overflow-x-auto rounded-2xl border border-border bg-card"><Table><TableHeader><TableRow><TableHead>Mês</TableHead><TableHead>Canal</TableHead><TableHead>Origem</TableHead><TableHead>Pedidos / NFs</TableHead><TableHead>Valor</TableHead><TableHead>Clientes</TableHead></TableRow></TableHeader><TableBody>{meses.map(r => <TableRow key={`${r.mes}-${r.canal}`}><TableCell>{r.mes.slice(5)}/{r.mes.slice(0, 4)}</TableCell><TableCell>{rotuloCanal[r.canal]}</TableCell><TableCell className="text-muted-foreground">{origem(r.canal)}</TableCell><TableCell>{r.pedidos}</TableCell><TableCell>{moeda(r.valor)}</TableCell><TableCell><Button variant="link" size="sm" onClick={() => setDrill({ mes: r.mes, canal: r.canal })}>Ver clientes</Button></TableCell></TableRow>)}</TableBody></Table>{!meses.length && <p className="p-4 text-sm text-muted-foreground">Nenhuma venda no período.</p>}</div>{drill && <div className={`${mimoCartao} space-y-3`}><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Clientes · {rotuloCanal[drill.canal]} · {drill.mes.slice(5)}/{drill.mes.slice(0, 4)}</h2><Button variant="outline" size="sm" onClick={() => setDrill(null)}>Fechar</Button></div><Table><TableHeader><TableRow><TableHead>Cliente</TableHead><TableHead>{CANAIS_DO_PAINEL.includes(drill.canal) ? "Pedidos" : "NFs"}</TableHead><TableHead>Valor</TableHead></TableRow></TableHeader><TableBody>{clientes.map(([key, c]) => <TableRow key={key}><TableCell>{c.cliente}</TableCell><TableCell>{c.pedidos}</TableCell><TableCell>{moeda(c.valor)}</TableCell></TableRow>)}</TableBody></Table>{!clientes.length && <p className="text-sm text-muted-foreground">Nenhum cliente no período.</p>}</div>}</>}
    {omie && omie.fora.vendedorSemCanal.nfs > 0 && <MimoAviso tom="atencao">{nfs(omie.fora.vendedorSemCanal.nfs)} ({moeda(omie.fora.vendedorSemCanal.valor)}) de vendedor ainda sem canal. Escolha o canal abaixo, em “Canal de cada vendedor do Omie”.</MimoAviso>}
    {omie && <MimoRecolhivel titulo="Canal de cada vendedor do Omie">
      <p className="text-sm text-muted-foreground">O Omie não informa o canal da venda: cada NF entra no canal do vendedor do pedido. A mudança vale para todos os períodos.</p>
      {salvar.isError && <MimoAviso tom="erro">{salvar.error instanceof Error ? salvar.error.message : "Não foi possível salvar."}</MimoAviso>}
      <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Vendedor</TableHead><TableHead>NFs no período</TableHead><TableHead>Valor no período</TableHead><TableHead>Canal</TableHead></TableRow></TableHeader><TableBody>{omie.vendedores.map(v => <TableRow key={v.codigo}><TableCell>{v.nome}</TableCell><TableCell>{v.nfs}</TableCell><TableCell>{moeda(v.valor)}</TableCell><TableCell><select aria-label={`Canal de ${v.nome}`} className="rounded border bg-background p-2 text-sm" value={v.canal ?? ""} disabled={omie.migracaoPendente || (salvar.isPending && salvar.variables?.vendedor === v.codigo)} onChange={e => { const canal = e.target.value; salvar.mutate({ vendedor: v.codigo, nome: v.nome, canal: ehCanalVendedorOmie(canal) ? canal : null }); }}><option value="">Sem canal</option>{CANAIS_VENDEDOR_OMIE.map(([c, nome]) => <option key={c} value={c}>{nome}</option>)}</select></TableCell></TableRow>)}</TableBody></Table></div>
    </MimoRecolhivel>}
    <MimoRecolhivel titulo="De onde vem cada número">
      <p className="text-muted-foreground">Tele vendas e Distribuidor Regional são os pedidos do painel (separados pelo canal escolhido no pedido), pelo mês de criação, fora rascunhos, cancelados e amostras, sem o frete cobrado do cliente. Venda direta e indireta vêm das NFs emitidas no Omie, pelo canal do vendedor da NF e pelo valor líquido (total − frete − devoluções). Os demais canais só entram pela integração do próprio canal.</p>
      {qe.data && <div className="space-y-2">
        <h3 className="font-semibold">E-commerce · loja virtual</h3>
        <ul className="space-y-1 text-muted-foreground">
          {shopify?.conectada && shopify.erro === null && <li>Shopify: {shopify.pedidos} {shopify.pedidos === 1 ? "pedido pago" : "pedidos pagos"} no período, pelo subtotal (itens após descontos e devoluções, sem frete). Fora da soma: {shopify.ignorados.naoPagos} não pagos, {shopify.ignorados.cancelados} cancelados, {shopify.ignorados.teste} de teste{shopify.ignorados.outraMoeda + shopify.ignorados.invalidos > 0 ? `, ${shopify.ignorados.outraMoeda + shopify.ignorados.invalidos} em outra moeda ou ilegíveis` : ""}.</li>}
          <li>Nuvem Shop (loja antiga, histórico já sincronizado): {qe.data.nuvem.pedidos} {qe.data.nuvem.pedidos === 1 ? "pedido pago" : "pedidos pagos"} no período, pelo total informado pela Nuvem Shop.</li>
          <li>A Shopify só entrega pedidos com mais de 60 dias se o app tiver a permissão read_all_orders.</li>
        </ul>
      </div>}
      {omie && <div className="space-y-2">
        <h3 className="font-semibold">NFs do Omie fora de venda direta e indireta</h3>
        <ul className="space-y-1 text-muted-foreground">
          <li>Pessoa física (CPF) sem vendedor: {nfs(omie.fora.ecommercePessoaFisica.nfs)} · {moeda(omie.fora.ecommercePessoaFisica.valor)} (linha própria: mistura loja virtual, marketplaces ainda não conectados e venda avulsa, então pode repetir parte do E-commerce)</li>
          <li>Vendedor de Tele vendas: {nfs(omie.fora.teleVendas.nfs)} · {moeda(omie.fora.teleVendas.valor)} (não somam de novo: já contam pelo painel)</li>
          <li>Vendedor fora destes canais: {nfs(omie.fora.ignoradas.nfs)} · {moeda(omie.fora.ignoradas.valor)}</li>
          <li>Empresa (CNPJ) sem vendedor no Omie: {nfs(omie.fora.semVendedor.nfs)} · {moeda(omie.fora.semVendedor.valor)} (em “Sem canal”; para mudar, informe o vendedor no pedido do Omie)</li>
          <li>Vendedor ainda sem canal: {nfs(omie.fora.vendedorSemCanal.nfs)} · {moeda(omie.fora.vendedorSemCanal.valor)} (em “Sem canal”; escolha o canal acima)</li>
          {omie.parciaisSemValor > 0 && <li>Devolução parcial sem valor no Omie: {nfs(omie.parciaisSemValor)} fora da soma</li>}
        </ul>
      </div>}
      <div className="space-y-2"><h3 className="font-semibold">Situação de cada canal</h3><p className="text-sm text-muted-foreground">Estes canais só recebem vendas pela integração do próprio canal; pedidos feitos no painel nunca entram aqui.</p><ul className="grid gap-2 sm:grid-cols-2">{CANAIS_POR_API.map(([canal, nome]) => <li key={canal} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm"><span>{nome}</span>{seloCanal(canal)}</li>)}</ul></div>
    </MimoRecolhivel>
  </section>;
}
