import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MimoSelo } from "@/components/mimo-ui";
import type { PedidoSalvo } from "@/lib/mimo-pedido";
import { listarComprovantesPixMimo } from "@/lib/mimo-comprovante-pix.functions";
import { hojeSaoPaulo, situacaoFrete, situacaoPagamento } from "@/lib/mimo-pedidos-pagamento-frete";

/** Selo "Pago / Pago em parte / Não pago / Boleto…" com a linha de detalhe. */
export function SeloPagamento({ pedido }: { pedido: PedidoSalvo }) {
  const s = situacaoPagamento(pedido, hojeSaoPaulo());
  if (!s) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <div className="space-y-1">
      <MimoSelo tom={s.tom} className="whitespace-nowrap">
        {s.rotulo}
      </MimoSelo>
      {s.detalhe && <p className="text-xs text-muted-foreground">{s.detalhe}</p>}
    </div>
  );
}

/** Situação do frete, mostrada junto do status do pedido. `comprovantes`: null = não se sabe. */
export function SeloFrete({
  pedido,
  comprovantes,
}: {
  pedido: PedidoSalvo;
  comprovantes: number | null;
}) {
  const s = situacaoFrete(pedido, comprovantes);
  return (
    <p
      title={s.detalhe || undefined}
      className={
        s.pendencia
          ? "text-xs font-medium text-[var(--warning)]"
          : s.tom === "ativo"
            ? "text-xs text-success"
            : "text-xs text-muted-foreground"
      }
    >
      {s.pendencia && <span aria-hidden="true">⚠ </span>}
      {s.rotulo}
    </p>
  );
}

/** Editor do pedido: pagamento e frete logo abaixo do andamento (só leitura, sem bloqueio). */
export function SituacaoPagamentoFrete({ pedido }: { pedido: PedidoSalvo }) {
  const listar = useServerFn(listarComprovantesPixMimo);
  // Mesma chave da lista de comprovantes do editor: uma leitura só para os dois.
  const q = useQuery({
    queryKey: ["mimo-comprovante-pix", pedido.id],
    queryFn: () => listar({ data: { pedidoId: pedido.id } }),
  });
  const comprovantes = q.data ? q.data.length : null;
  const frete = situacaoFrete(pedido, comprovantes);
  return (
    <section
      aria-label="Pagamento e frete do pedido"
      className="grid gap-3 rounded-xl border border-border p-3 text-sm sm:grid-cols-2"
    >
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">Pagamento</p>
        <SeloPagamento pedido={pedido} />
        {comprovantes !== null && (
          <p className="text-xs text-muted-foreground">
            {comprovantes === 0
              ? "Nenhum comprovante anexado"
              : comprovantes === 1
                ? "1 comprovante anexado"
                : `${comprovantes} comprovantes anexados`}{" "}
            (aba Pagamento)
          </p>
        )}
      </div>
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">Frete</p>
        <SeloFrete pedido={pedido} comprovantes={comprovantes} />
        {frete.detalhe && <p className="text-xs text-muted-foreground">{frete.detalhe}</p>}
      </div>
    </section>
  );
}
