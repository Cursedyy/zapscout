import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoMercadoPage } from "@/components/mimo-mercado-page";

export const Route = createFileRoute("/_authenticated/mimo/mercado")({
  pendingComponent: MimoCarregando,
  head: () => ({
    meta: [
      { title: "Inteligência de mercado — MiMo" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: MimoMercadoPage,
});
