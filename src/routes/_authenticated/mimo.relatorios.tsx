import { MimoCarregando } from "@/components/mimo-carregando";
import { createFileRoute } from "@tanstack/react-router";
import { MimoRelatoriosPage } from "@/components/mimo-relatorios-page";

export const Route = createFileRoute("/_authenticated/mimo/relatorios")({
  pendingComponent: MimoCarregando,
  pendingMs: 150,
  pendingMinMs: 200,
  head: () => ({ meta: [
    { title: "Relatórios — MiMo" },
    { name: "description", content: "Relatórios semanais e exportação CSV da MiMo." },
    { property: "og:title", content: "Relatórios — MiMo" },
    { property: "og:description", content: "Relatórios semanais e exportação CSV da MiMo." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: MimoRelatoriosPage,
});