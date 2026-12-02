import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { conversaoPedidosMimo } from "@/lib/mimo-comercial-conversao.functions";
import { razao, type FiltroDashboard } from "@/lib/mimo-dashboard";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { MimoAviso, MimoIndicador, mimoCartao } from "./mimo-ui";

const dia = (v: string) => v.split("-").reverse().join("/");
const pct = (v: number | null) =>
  v === null
    ? "—"
    : `${v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const brl = (v: number | null) =>
  v === null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const detalhe = "mt-1 block font-sans text-xs font-normal text-muted-foreground";

export function MimoConversaoPedidos({
  filtro,
  midia,
}: {
  filtro: FiltroDashboard;
  midia?: { investimento: number | null; atualizando: boolean };
}) {
  const fn = useServerFn(conversaoPedidosMimo);
  const q = useQuery({
    queryKey: ["mimo-conversao-pedidos", filtro],
    queryFn: () => fn({ data: filtro }),
    retry: false,
  });
  // A failed refresh must not leave old conversion figures looking authoritative.
  const d = !q.isError && q.data?.disponivel ? q.data : null;
  const motivo = q.isPending
    ? "Apurando pedidos…"
    : q.isError
      ? "Pedidos não apurados. Tente novamente."
      : q.data && !q.data.disponivel
        ? q.data.motivo
        : "Apuração indisponível.";
  const investimento = midia?.atualizando ? null : (midia?.investimento ?? null);
  const cac =
    d && investimento !== null && investimento > 0 ? razao(investimento, d.clientes) : null;

  return (
    <section className={cn(mimoCartao, "space-y-4")}>
      <div>
        <h2 className="text-lg">Conversão pelo Tira-pedido · equipe comercial</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Leads que entraram de {dia(filtro.inicio)} a {dia(filtro.fim)}, com pedidos confirmados
          pela primeira vez nesse mesmo período, no horário de São Paulo. Considera o estado atual
          do pedido. Fechamentos manuais e vendas antigas em planilha são acompanhados
          separadamente.
        </p>
      </div>
      {midia && (
        <dl aria-label="Indicadores oficiais do Tira-pedido" className="grid gap-3 sm:grid-cols-2">
          <MimoIndicador
            rotulo="Taxa de conversão"
            valor={
              <>
                {pct(d?.taxa ?? null)}
                <span className={detalhe}>
                  {d ? `${d.clientes} clientes do Tira-pedido ÷ ${d.leads} leads` : motivo}
                </span>
              </>
            }
          />
          <MimoIndicador
            rotulo="CAC de mídia"
            valor={
              <>
                {brl(cac)}
                <span className={detalhe}>
                  {!d
                    ? motivo
                    : midia.atualizando
                      ? "Atualizando investimento do período…"
                      : investimento === null || investimento <= 0
                        ? "Sem investimento Meta atribuível neste período e filtros."
                        : d.clientes === 0
                          ? "Nenhum cliente do Tira-pedido neste período e filtros."
                          : "Investimento Meta ÷ clientes do Tira-pedido"}
                </span>
              </>
            }
          />
        </dl>
      )}
      {!d ? (
        <MimoAviso tom={q.isError ? "erro" : "neutro"} role={q.isError ? "alert" : "status"}>
          {motivo}{" "}
          {q.isError && (
            <Button variant="link" onClick={() => void q.refetch()}>
              Tentar novamente
            </Button>
          )}
        </MimoAviso>
      ) : (
        <dl className="grid gap-3 sm:grid-cols-3">
          <MimoIndicador
            rotulo="Clientes convertidos / leads"
            valor={`${d.clientes} / ${d.leads} · ${pct(d.taxa)}`}
          />
          <MimoIndicador
            rotulo="Pedidos confirmados"
            valor={`${d.pedidos} · ${brl(d.valorConfirmado / 100)}`}
          />
          <MimoIndicador rotulo="Valor em estados faturados" valor={brl(d.valorFaturado / 100)} />
        </dl>
      )}
    </section>
  );
}
