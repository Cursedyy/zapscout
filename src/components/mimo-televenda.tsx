import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Headset } from "lucide-react";
import type { PapelMimo } from "@/lib/mimo-acesso";
import { MimoCanaisDashboard } from "./mimo-dashboard-canal-page";
import { MimoDashboardPage } from "./mimo-dashboard-page";
import { MimoIndicadoresTelevendas } from "./mimo-indicadores-televendas";
import { MimoSalesPerformance } from "./mimo-sales-performance";
import { MimoCabecalho, MimoRecolhivel } from "./mimo-ui";
import { MimoVendasMensais } from "./mimo-vendas-mensais";

/** Só monta (e só consulta) o conteúdo na primeira vez que o bloco é aberto. */
function SobDemanda({ titulo, children }: { titulo: string; children: ReactNode }) {
  const [aberto, setAberto] = useState(false);
  return (
    <MimoRecolhivel titulo={titulo} aoAlternar={(a) => a && setAberto(true)}>
      {aberto && children}
    </MimoRecolhivel>
  );
}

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
        <SobDemanda titulo="Analisar por período, campanha e origem">
          <MimoDashboardPage papel={papel} secao="televenda" />
        </SobDemanda>
        <SobDemanda titulo="Consolidado do ano">
          <MimoIndicadoresTelevendas />
        </SobDemanda>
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
