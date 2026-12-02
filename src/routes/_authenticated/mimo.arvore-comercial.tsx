import { createFileRoute } from "@tanstack/react-router";
import { MimoArvorePage } from "@/components/mimo-arvore-page";
import { MimoCarregando } from "@/components/mimo-carregando";
export const Route = createFileRoute("/_authenticated/mimo/arvore-comercial")({
  component: MimoArvorePage,
  pendingComponent: MimoCarregando,
  head: () => ({ meta: [{ title: "Árvore Comercial MiMo" }] }),
});
