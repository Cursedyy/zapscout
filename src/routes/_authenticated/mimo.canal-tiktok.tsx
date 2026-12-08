import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoDashboardCanalPage } from "@/components/mimo-dashboard-canal-page";

export const Route = createFileRoute("/_authenticated/mimo/canal-tiktok")({
  pendingComponent: MimoCarregando,
  head: () => ({ meta: [{ title: "TikTok — Dashboard MiMo" }] }),
  component: CanalTikTok,
});

function CanalTikTok() {
  const { mimoAcesso } = Route.useRouteContext();
  if (!mimoAcesso.autorizado) return null;
  return <MimoDashboardCanalPage canal="tiktok" />;
}
