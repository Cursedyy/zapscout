import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoDashboardPage } from "@/components/mimo-dashboard-page";

export const Route = createFileRoute("/_authenticated/mimo/trafego-pago")({
  pendingComponent: MimoCarregando,
  head: () => ({ meta: [{ title: "Tráfego pago — MiMo" }] }),
  component: TrafegoPago,
});

function TrafegoPago() {
  const { mimoAcesso } = Route.useRouteContext();
  if (!mimoAcesso.autorizado) return null;
  return <MimoDashboardPage papel={mimoAcesso.papel} secao="trafego" />;
}
