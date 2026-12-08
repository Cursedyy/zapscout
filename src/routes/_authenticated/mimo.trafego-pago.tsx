import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoDashboardPage } from "@/components/mimo-dashboard-page";
import { MimoPerformanceAds } from "@/components/mimo-performance-ads";
import { vePainelGeral } from "@/lib/mimo-acesso";

export const Route = createFileRoute("/_authenticated/mimo/trafego-pago")({
  pendingComponent: MimoCarregando,
  head: () => ({ meta: [{ title: "Tráfego pago — MiMo" }] }),
  component: TrafegoPago,
});

function TrafegoPago() {
  const { mimoAcesso } = Route.useRouteContext();
  if (!mimoAcesso.autorizado) return null;
  return (
    <>
      {/* Planilha modelo de dez/2026: Performance Meta Ads - Televendas, acumulado até ontem. */}
      {vePainelGeral(mimoAcesso.papel) && <MimoPerformanceAds />}
      <MimoDashboardPage papel={mimoAcesso.papel} secao="trafego" />
    </>
  );
}
