import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoDashboardCanalPage } from "@/components/mimo-dashboard-canal-page";

export const Route = createFileRoute("/_authenticated/mimo/canal-amazon")({
  pendingComponent: MimoCarregando,
  head: () => ({ meta: [{ title: "Amazon — Dashboard MiMo" }] }),
  component: CanalAmazon,
});

function CanalAmazon() {
  const { mimoAcesso } = Route.useRouteContext();
  if (!mimoAcesso.autorizado) return null;
  return <MimoDashboardCanalPage canal="amazon" />;
}
