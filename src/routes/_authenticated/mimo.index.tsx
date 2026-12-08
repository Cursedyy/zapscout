import { MimoCarregando } from "@/components/mimo-carregando";
import { createFileRoute, Link } from "@tanstack/react-router";
import { MimoDashboardPage } from "@/components/mimo-dashboard-page";
import { vePainelGeral } from "@/lib/mimo-acesso";
import { MimoPainelPedidos } from "@/components/mimo-painel-pedidos";

import { MimoCanaisDashboard } from "@/components/mimo-dashboard-canal-page";
import { MimoVendasMensais } from "@/components/mimo-vendas-mensais";
import { MimoIndicadoresTelevendas } from "@/components/mimo-indicadores-televendas";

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
  return <>
    {(papel === "administrador" || papel === "gestor") && (
      <div className="mx-auto max-w-6xl px-4 pt-4 md:px-8 md:pt-8">
        <MimoCanaisDashboard atual="televendas" />
      </div>
    )}
    {(papel === "administrador" || papel === "gestor") && <MimoVendasMensais />}
    {/* Planilhas modelo de dez/2026: indicadores diários, leads e consolidado do ano. */}
    {(papel === "administrador" || papel === "gestor") && <MimoIndicadoresTelevendas />}
    <MimoDashboardPage papel={papel} secao={vePainelGeral(papel) ? "televenda" : undefined} />
    {/* Pedidos, cobertura e vendas por vendedor ficam na própria área (feedback de 06/12/2026: cada informação no seu setor). */}
    {(papel === "administrador" || papel === "gestor") && (
      <div className="mx-auto max-w-6xl px-4 pb-8 md:px-8">
        <p className="rounded-xl border border-border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          O painel de pedidos, a cobertura e as vendas por vendedor ficam em{" "}
          <Link to="/mimo/pedidos" className="text-primary underline underline-offset-2">
            Pedidos e entregas › Pedidos
          </Link>
          .
        </p>
      </div>
    )}
  </>;
}
