import { MimoCarregando } from "@/components/mimo-carregando";
import { lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { vePainelGeral } from "@/lib/mimo-acesso";
import { MimoPainelPedidos } from "@/components/mimo-painel-pedidos";

import { MimoTelevenda } from "@/components/mimo-televenda";

// Leva a biblioteca de gráficos, que a página inicial da gestão não usa. O layout MiMo já tem o Suspense.
const MimoDashboardPage = lazy(() =>
  import("@/components/mimo-dashboard-page").then((m) => ({ default: m.MimoDashboardPage })),
);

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
