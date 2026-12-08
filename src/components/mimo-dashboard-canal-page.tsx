import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, PlugZap, ShoppingCart } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MimoAviso, MimoCabecalho, MimoRecolhivel, MimoSelo, mimoCartao } from "@/components/mimo-ui";
import {
  CANAIS_DASHBOARD,
  mesAnterior,
  periodoDoMes,
  resumoSite,
  variacaoPercentual,
  type CanalDashboard,
} from "@/lib/mimo-dashboard-canais";
import { diaComercial } from "@/lib/mimo-comercial";
import { ROTULO_LOJA } from "@/lib/mimo-vendas-ecommerce";
import { consultarPedidosSite } from "@/lib/mimo-vendas-canal.functions";

const moeda = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const diaSemana = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "short", timeZone: "UTC" });
const nomeMes = (mes: string) =>
  new Date(`${mes}-15T12:00:00Z`).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** Barra que troca o Dashboard entre os canais de venda (o "flag" pedido pela equipe). */
export function MimoCanaisDashboard({ atual }: { atual: CanalDashboard }) {
  return (
    <nav aria-label="Canal do dashboard" className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
        Canal
      </span>
      {CANAIS_DASHBOARD.map((c) => (
        <Link
          key={c.id}
          to={c.to}
          aria-current={c.id === atual ? "page" : undefined}
          className={cn(
            "rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            c.id === atual
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-muted",
          )}
        >
          {c.rotulo}
        </Link>
      ))}
    </nav>
  );
}

function Indicador({
  rotulo,
  valor,
  detalhe,
}: {
  rotulo: string;
  valor: string;
  detalhe?: string;
}) {
  return (
    <div className="rounded-xl bg-muted/60 px-4 py-3">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="mt-1 font-display text-2xl tabular-nums">{valor}</dd>
      {detalhe && <dd className="mt-1 text-xs text-muted-foreground">{detalhe}</dd>}
    </div>
  );
}

const variacao = (atual: number, anterior: number | undefined) => {
  if (anterior === undefined) return undefined;
  const v = variacaoPercentual(atual, anterior);
  if (v === null) return "sem base no mesmo período do mês anterior";
  return `${v > 0 ? "+" : ""}${v.toLocaleString("pt-BR")}% sobre o mesmo período do mês anterior`;
};

function DashboardSite() {
  const consultar = useServerFn(consultarPedidosSite);
  const hoje = diaComercial(new Date().toISOString());
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const periodo = useMemo(() => periodoDoMes(mes, hoje), [mes, hoje]);
  // Mesmo trecho do mês anterior (dia 1 até o mesmo dia), para comparar mês parcial com mês parcial.
  const anterior = useMemo(() => {
    const m = mesAnterior(mes);
    const inteiro = periodoDoMes(m, hoje);
    const mesmoDia = `${m}-${periodo.fim.slice(8)}`;
    return { inicio: inteiro.inicio, fim: mesmoDia < inteiro.fim ? mesmoDia : inteiro.fim };
  }, [mes, hoje, periodo.fim]);
  const opcoes = { retry: false, staleTime: 5 * 60_000, refetchOnWindowFocus: false } as const;
  const atual = useQuery({
    queryKey: ["mimo-dashboard-site", periodo.inicio, periodo.fim],
    queryFn: () => consultar({ data: periodo }),
    ...opcoes,
  });
  const passado = useQuery({
    queryKey: ["mimo-dashboard-site", anterior.inicio, anterior.fim],
    queryFn: () => consultar({ data: anterior }),
    ...opcoes,
  });
  const r = useMemo(
    () => (atual.data ? resumoSite(atual.data.pedidos, periodo.inicio, periodo.fim) : null),
    [atual.data, periodo],
  );
  const rAnterior = useMemo(
    () => (passado.data ? resumoSite(passado.data.pedidos, anterior.inicio, anterior.fim) : null),
    [passado.data, anterior],
  );
  const maiorDia = r ? Math.max(1, ...r.dias.map((d) => d.valor)) : 1;
  const shopify = atual.data?.shopify;
  return (
    <>
      <form
        className={cn(mimoCartao, "flex flex-wrap items-end gap-3")}
        onSubmit={(e) => e.preventDefault()}
      >
        <label className="grid gap-1 text-sm">
          Mês
          <Input
            type="month"
            value={mes}
            max={hoje.slice(0, 7)}
            onChange={(e) => {
              if (/^\d{4}-\d{2}$/.test(e.target.value) && e.target.value <= hoje.slice(0, 7))
                setMes(e.target.value);
            }}
          />
        </label>
        <p className="pb-2 text-sm text-muted-foreground">
          {dataBr(periodo.inicio)} a {dataBr(periodo.fim)}
        </p>
        {shopify &&
          (shopify.conectada && !shopify.erro ? (
            <MimoSelo tom="ativo">Conectado · Shopify</MimoSelo>
          ) : (
            <MimoSelo tom="atencao">
              {shopify.conectada ? "Shopify com falha" : "Shopify não conectada"}
            </MimoSelo>
          ))}
      </form>
      {atual.isFetching ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Consultando os
          pedidos da loja…
        </p>
      ) : atual.isError ? (
        <div role="alert" className={cn(mimoCartao, "space-y-3 text-sm")}>
          <p className="text-destructive">
            {atual.error instanceof Error && atual.error.message
              ? atual.error.message
              : "Não foi possível consultar os pedidos da loja."}
          </p>
          <Button variant="outline" onClick={() => void atual.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : r && atual.data ? (
        <>
          {shopify?.conectada && shopify.erro && (
            <MimoAviso tom="atencao">
              {shopify.erro} Os números abaixo não incluem a Shopify neste momento.
            </MimoAviso>
          )}
          {shopify && !shopify.conectada && (
            <MimoAviso tom="atencao">
              A loja Shopify não está conectada ao painel; aparecem só os pedidos antigos da Nuvem
              Shop.
            </MimoAviso>
          )}
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Indicador
              rotulo="Faturamento do site"
              valor={moeda(r.valor)}
              detalhe={variacao(r.valor, rAnterior?.valor)}
            />
            <Indicador
              rotulo="Pedidos pagos"
              valor={r.pedidos.toLocaleString("pt-BR")}
              detalhe={variacao(r.pedidos, rAnterior?.pedidos)}
            />
            <Indicador
              rotulo="Ticket médio"
              valor={r.ticketMedio === null ? "Sem pedidos" : moeda(r.ticketMedio)}
              detalhe={
                rAnterior
                  ? rAnterior.ticketMedio === null
                    ? "sem pedidos no mesmo período do mês anterior"
                    : `${moeda(rAnterior.ticketMedio)} no mesmo período do mês anterior`
                  : undefined
              }
            />
            <Indicador
              rotulo="Melhor dia"
              valor={r.melhorDia ? dataBr(r.melhorDia.dia).slice(0, 5) : "—"}
              detalhe={
                r.melhorDia
                  ? `${moeda(r.melhorDia.valor)} em ${r.melhorDia.pedidos} pedido${r.melhorDia.pedidos === 1 ? "" : "s"}`
                  : "Nenhuma venda no período"
              }
            />
          </dl>
          {r.lojas.length > 1 && (
            <p className="text-sm text-muted-foreground">
              {r.lojas
                .map(
                  (l) =>
                    `${ROTULO_LOJA[l.origem]}: ${moeda(l.valor)} em ${l.pedidos} pedido${l.pedidos === 1 ? "" : "s"}`,
                )
                .join(" · ")}
            </p>
          )}
          <section className="space-y-3" aria-labelledby="site-dias">
            <h2 id="site-dias" className="font-display text-lg">
              Vendas por dia · {nomeMes(mes)}
            </h2>
            <div className="overflow-x-auto rounded-2xl border border-border bg-card">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground [&_th]:font-medium">
                  <tr>
                    <th scope="col" className="px-4 py-2 text-left">
                      Dia
                    </th>
                    <th scope="col" className="px-4 py-2 text-right">
                      Pedidos
                    </th>
                    <th scope="col" className="px-4 py-2 text-right">
                      Faturamento
                    </th>
                    <th scope="col" className="w-1/3 px-4 py-2 text-left">
                      <span className="sr-only">Proporção</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {r.dias.map((d) => (
                    <tr key={d.dia} className="border-t border-border">
                      <th scope="row" className="px-4 py-2 text-left font-normal tabular-nums">
                        {dataBr(d.dia).slice(0, 5)}{" "}
                        <span className="text-xs text-muted-foreground">{diaSemana(d.dia)}</span>
                      </th>
                      <td className="px-4 py-2 text-right tabular-nums">{d.pedidos}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{moeda(d.valor)}</td>
                      <td className="px-4 py-2">
                        <div
                          aria-hidden="true"
                          className="h-2 rounded-full bg-primary"
                          style={{ width: `${Math.round((d.valor * 100) / maiorDia)}%` }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-border bg-muted/50 font-medium">
                    <th scope="row" className="px-4 py-2 text-left">
                      Total
                    </th>
                    <td className="px-4 py-2 text-right tabular-nums">{r.pedidos}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{moeda(r.valor)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
          <MimoRecolhivel titulo="Como estes números são calculados">
            <p className="text-muted-foreground">
              Pedidos pagos da loja virtual (Shopify, e Nuvem Shop até a migração), pelo dia em que
              foram feitos. Não entram pedidos cancelados, de teste ou ainda não pagos. O valor da
              Shopify é o dos produtos depois de descontos e devoluções, sem o frete. É a mesma
              leitura da linha E-commerce em Vendas por canal.
              {shopify?.conectada && shopify.erro === null
                ? ` Fora da conta neste período: ${shopify.ignorados.naoPagos} não pago(s), ${shopify.ignorados.cancelados} cancelado(s), ${shopify.ignorados.teste} de teste.`
                : ""}
            </p>
          </MimoRecolhivel>
        </>
      ) : null}
    </>
  );
}

const SEM_INTEGRACAO: Record<"mercado_livre" | "tiktok" | "amazon", { nome: string; falta: string }> =
  {
    mercado_livre: {
      nome: "Mercado Livre",
      falta: "o acesso de desenvolvedor da conta do Mercado Livre (aplicação com permissão de leitura de pedidos)",
    },
    tiktok: {
      nome: "TikTok Shop",
      falta: "o aplicativo da loja no Partner Center do TikTok Shop (App Key e App Secret)",
    },
    amazon: {
      nome: "Amazon",
      falta: "o acesso à API de vendedores da Amazon (SP-API) da conta da MiMo",
    },
  };

function CanalSemIntegracao({ canal }: { canal: "mercado_livre" | "tiktok" | "amazon" }) {
  const c = SEM_INTEGRACAO[canal];
  return (
    <div className={cn(mimoCartao, "space-y-3 text-sm")}>
      <p className="flex items-center gap-2 font-medium">
        <PlugZap aria-hidden="true" className="size-4 text-muted-foreground" /> {c.nome} ainda não
        está conectado ao painel
      </p>
      <p className="text-muted-foreground">
        As vendas deste canal só entram por integração direta com a plataforma, para não misturar
        com os outros canais. Para ligar, falta {c.falta}. Enquanto isso, nenhum número é mostrado
        aqui — nada é estimado.
      </p>
      <p className="text-muted-foreground">
        O comparativo entre todos os canais fica em{" "}
        <Link to="/mimo/vendas-por-canal" className="text-primary underline underline-offset-2">
          Gestão › Vendas por canal
        </Link>
        .
      </p>
    </div>
  );
}

const TITULOS: Record<Exclude<CanalDashboard, "televendas">, { titulo: string; descricao: string }> =
  {
    site: {
      titulo: "Site",
      descricao: "Vendas da loja virtual da MiMo: pedidos pagos, faturamento e ticket médio por dia.",
    },
    mercado_livre: { titulo: "Mercado Livre", descricao: "Vendas da MiMo no Mercado Livre." },
    tiktok: { titulo: "TikTok", descricao: "Vendas da MiMo no TikTok Shop." },
    amazon: { titulo: "Amazon", descricao: "Vendas da MiMo na Amazon." },
  };

export function MimoDashboardCanalPage({ canal }: { canal: Exclude<CanalDashboard, "televendas"> }) {
  const t = TITULOS[canal];
  return (
    <section className="mx-auto max-w-6xl space-y-6 p-4 md:p-8" aria-labelledby="canal-titulo">
      <MimoCanaisDashboard atual={canal} />
      <MimoCabecalho
        id="canal-titulo"
        faixa="Dashboard"
        titulo={t.titulo}
        icon={ShoppingCart}
        descricao={t.descricao}
      />
      {canal === "site" ? <DashboardSite /> : <CanalSemIntegracao canal={canal} />}
    </section>
  );
}
