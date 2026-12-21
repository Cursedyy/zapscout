import { createFileRoute, Link } from "@tanstack/react-router";
import { Megaphone } from "lucide-react";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoPerformanceAds } from "@/components/mimo-performance-ads";
import { MimoCabecalho } from "@/components/mimo-ui";

export const Route = createFileRoute("/_authenticated/mimo/trafego-pago")({
  pendingComponent: MimoCarregando,
  head: () => ({ meta: [{ title: "Tráfego pago — MiMo" }] }),
  component: TrafegoPago,
});

function TrafegoPago() {
  const { mimoAcesso } = Route.useRouteContext();
  if (!mimoAcesso.autorizado) return null;
  return (
    <div className="pb-8">
      <div className="mx-auto max-w-7xl px-4 pt-4 md:px-8 md:pt-8">
        <MimoCabecalho faixa="Dashboard" titulo="Tráfego pago" icon={Megaphone} />
      </div>
      {/* Só o placar, o funil por campanha e os detalhes: o resto saiu a pedido do líder em 21/12/2026. */}
      <MimoPerformanceAds />
      <div className="mx-auto max-w-7xl px-4 pt-6 md:px-8">
        <p className="text-sm text-muted-foreground">
          Atualizar o Meta Ads e escolher as campanhas captadas fica em{" "}
          <Link to="/mimo/meta-ads" className="text-primary underline underline-offset-2">
            Marketing › Meta Ads
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
