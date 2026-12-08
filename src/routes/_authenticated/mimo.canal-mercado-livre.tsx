import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoDashboardCanalPage } from "@/components/mimo-dashboard-canal-page";

export const Route = createFileRoute("/_authenticated/mimo/canal-mercado-livre")({
  pendingComponent: MimoCarregando,
  head: () => ({ meta: [{ title: "Mercado Livre — Dashboard MiMo" }] }),
  component: CanalMercadoLivre,
});

function CanalMercadoLivre() {
  const { mimoAcesso } = Route.useRouteContext();
  if (!mimoAcesso.autorizado) return null;
  return <MimoDashboardCanalPage canal="mercado_livre" />;
}
