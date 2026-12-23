import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoCriativosPage } from "@/components/mimo-criativos-page";

export const Route = createFileRoute("/_authenticated/mimo/criativos")({
  pendingComponent: MimoCarregando,
  head: () => ({ meta: [{ title: "Gerador de criativos — MiMo" }] }),
  component: MimoCriativosPage,
});
