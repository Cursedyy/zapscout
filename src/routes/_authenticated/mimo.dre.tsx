import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoDrePage } from "@/components/mimo-dre-page";

export const Route = createFileRoute("/_authenticated/mimo/dre")({
  pendingComponent: MimoCarregando,
  head: () => ({ meta: [{ title: "DRE — MiMo" }] }),
  component: MimoDrePage,
});
