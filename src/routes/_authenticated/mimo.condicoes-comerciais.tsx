import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoCondicoesComerciaisPage } from "@/components/mimo-condicoes-comerciais-page";
import { veAnaliseCredito } from "@/lib/mimo-acesso";

export const Route = createFileRoute("/_authenticated/mimo/condicoes-comerciais")({
  pendingComponent: MimoCarregando,
  head: () => ({
    meta: [
      { title: "Condições comerciais — MiMo" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Pagina,
});

function Pagina() {
  const { mimoAcesso } = Route.useRouteContext();
  return (
    <MimoCondicoesComerciaisPage
      veAnaliseCredito={mimoAcesso.autorizado && veAnaliseCredito(mimoAcesso.papel)}
    />
  );
}
