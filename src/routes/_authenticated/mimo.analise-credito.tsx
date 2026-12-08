import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoAnaliseCreditoPage } from "@/components/mimo-analise-credito-page";
import { documentoAnaliseSchema } from "@/lib/mimo-credito-historico";

export const Route = createFileRoute("/_authenticated/mimo/analise-credito")({
  // Abre direto o histórico de um CNPJ/CPF (atalho da consulta de crédito na Inadimplência).
  validateSearch: (busca: Record<string, unknown>): { documento?: string } => {
    const r = documentoAnaliseSchema.safeParse(
      typeof busca.documento === "string" ? busca.documento : "",
    );
    return { documento: r.success ? r.data : undefined };
  },
  pendingComponent: MimoCarregando,
  head: () => ({ meta: [{ title: "Análise de crédito — MiMo" }] }),
  component: Pagina,
});

function Pagina() {
  const { documento } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { mimoAcesso } = Route.useRouteContext();
  return (
    <MimoAnaliseCreditoPage
      papel={mimoAcesso.autorizado ? mimoAcesso.papel : "vendedor"}
      documento={documento}
      onDocumento={(d) => void navigate({ search: d ? { documento: d } : {} })}
    />
  );
}
