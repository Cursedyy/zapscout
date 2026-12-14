import { MimoCarregando } from "@/components/mimo-carregando";
import { createFileRoute } from "@tanstack/react-router";
import { MimoDashboardPage } from "@/components/mimo-dashboard-page";
import { vePainelGeral } from "@/lib/mimo-acesso";
import { MimoPainelPedidos } from "@/components/mimo-painel-pedidos";

import { MimoTelevenda } from "@/components/mimo-televenda";

export const Route = createFileRoute("/_authenticated/mimo/")({
  pendingComponent: MimoCarregando,
  pendingMs: 150,
  pendingMinMs: 200,
  head: () => ({ meta: [
    { title: "Dashboard — MiMo" },
    { name: "description", content: "Indicadores comerciais privados da MiMo." },
    { property: "og:title", content: "Dashboard — MiMo" },
    { property: "og:description", content: "Indicadores comerciais privados da MiMo." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
  component: MimoIndex,
});

function MimoIndex() {
  const { mimoAcesso } = Route.useRouteContext();
  if (!mimoAcesso.autorizado) return null;
  if (mimoAcesso.papel === "administrativo") return <MimoPainelPedidos />;
  const { papel } = mimoAcesso;
  if (papel !== "administrador" && papel !== "gestor")
    return <MimoDashboardPage papel={papel} secao={vePainelGeral(papel) ? "televenda" : undefined} />;
  return <MimoTelevenda papel={papel} />;
}
