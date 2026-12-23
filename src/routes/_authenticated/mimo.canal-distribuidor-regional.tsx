import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoDashboardCanalPage } from "@/components/mimo-dashboard-canal-page";

export const Route = createFileRoute("/_authenticated/mimo/canal-distribuidor-regional")({
  pendingComponent: MimoCarregando,
  head: () => ({ meta: [{ title: "Distribuidor Regional — Dashboard MiMo" }] }),
  component: CanalDistribuidorRegional,
});

function CanalDistribuidorRegional() {
  const { mimoAcesso } = Route.useRouteContext();
  if (!mimoAcesso.autorizado) return null;
  return <MimoDashboardCanalPage canal="distribuidor_regional" />;
}
