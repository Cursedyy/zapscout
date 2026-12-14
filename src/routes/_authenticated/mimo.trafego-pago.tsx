import { createFileRoute, Link } from "@tanstack/react-router";
import { Megaphone } from "lucide-react";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoDashboardPage } from "@/components/mimo-dashboard-page";
import { MimoPerformanceAds } from "@/components/mimo-performance-ads";
import { MimoRelatoriosPage } from "@/components/mimo-relatorios-page";
import { MimoCabecalho, MimoSobDemanda } from "@/components/mimo-ui";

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
      {/* Planilha modelo de dez/2026: Performance Meta Ads - Televendas, acumulado até ontem. */}
      <MimoPerformanceAds />
      <div className="mx-auto max-w-7xl space-y-3 px-4 pt-6 md:px-8">
        <MimoSobDemanda titulo="Analisar por período, campanha e origem">
          <MimoDashboardPage papel={mimoAcesso.papel} secao="trafego" />
        </MimoSobDemanda>
        <MimoSobDemanda titulo="Comparar com o período anterior e exportar CSV">
          <MimoRelatoriosPage embutido />
        </MimoSobDemanda>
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
