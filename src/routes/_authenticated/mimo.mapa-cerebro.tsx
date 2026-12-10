import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoCerebroMapaPage } from "@/components/mimo-cerebro-mapa-page";

export const Route = createFileRoute("/_authenticated/mimo/mapa-cerebro")({
  pendingComponent: MimoCarregando,
  head: () => ({ meta: [{ title: "Mapa do cérebro — MiMo" }] }),
  component: MimoCerebroMapaPage,
});
