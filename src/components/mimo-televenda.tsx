import { lazy, Suspense } from "react";
import { Link } from "@tanstack/react-router";
import { Headset } from "lucide-react";
import type { PapelMimo } from "@/lib/mimo-acesso";
import { MimoCanaisDashboard } from "./mimo-dashboard-canal-page";
import { MimoCarregando } from "./mimo-carregando";
import { MimoIndicadoresTelevendas } from "./mimo-indicadores-televendas";
import { MimoPilotoAB } from "./mimo-piloto-ab";
import { MimoSalesPerformance } from "./mimo-sales-performance";
import { MimoCabecalho, MimoSobDemanda } from "./mimo-ui";
import { MimoVendasMensais } from "./mimo-vendas-mensais";

// Leva a biblioteca de gráficos: só baixa quando a seção é aberta.
const MimoDashboardPage = lazy(() =>
  import("./mimo-dashboard-page").then((m) => ({ default: m.MimoDashboardPage })),
);

/** Tele-venda da gestão numa página só: vendas do mês, funil e, recolhido, o que é consulta eventual. */
export function MimoTelevenda({ papel }: { papel: PapelMimo }) {
  return (
    <div className="pb-8">
      <div className="mx-auto max-w-7xl space-y-4 px-4 pt-4 md:px-8 md:pt-8">
        <MimoCanaisDashboard atual="televendas" />
        <MimoCabecalho faixa="Sales Performance" titulo="Tele-venda" icon={Headset} />
      </div>
      <MimoVendasMensais />
      <MimoSalesPerformance />
      <div className="mx-auto max-w-7xl space-y-3 px-4 pt-6 md:px-8">
        {Date.now() < Date.parse("2027-01-01T03:00:00Z") && (
          <MimoSobDemanda titulo="Piloto A×B da jornada comercial (16 a 18/12)">
            <MimoPilotoAB />
          </MimoSobDemanda>
        )}
        <MimoSobDemanda titulo="Analisar por período, campanha e origem">
          <Suspense fallback={<MimoCarregando />}>
            <MimoDashboardPage papel={papel} secao="televenda" />
          </Suspense>
        </MimoSobDemanda>
        <MimoSobDemanda titulo="Consolidado do ano">
          <MimoIndicadoresTelevendas />
        </MimoSobDemanda>
        <p className="text-sm text-muted-foreground">
          Pedidos, cobertura e vendas por vendedor ficam em{" "}
          <Link to="/mimo/pedidos" className="text-primary underline underline-offset-2">
            Pedidos e entregas › Pedidos
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
