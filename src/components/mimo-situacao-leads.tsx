import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DIAS_LEAD_PARADO,
  SITUACOES_LEAD,
  type ContagemSituacao,
  type SituacaoLead,
} from "@/lib/mimo-situacao-lead";
import { cn } from "@/lib/utils";
import { MimoAviso, MimoRecolhivel, mimoCartao } from "./mimo-ui";

const num = (v: number) => v.toLocaleString("pt-BR");

export function MimoSituacaoLeads({
  dados,
  comPedidos,
}: {
  dados: ContagemSituacao | null;
  comPedidos: boolean;
}) {
  if (!dados) {
    return <MimoAviso>Não foi possível calcular a situação dos leads neste período.</MimoAviso>;
  }
  return (
    <section aria-labelledby="situacao-leads" className="space-y-3">
      <h2 id="situacao-leads" className="text-lg">
        Situação dos leads do período
      </h2>
      <div className={cn(mimoCartao, "overflow-x-auto p-0")}>
        <Table aria-label="Situação dos leads do período">
          <TableHeader>
            <TableRow>
              {["Situação", "Todos os leads", "Vindos do Meta Ads"].map((h) => (
                <TableHead key={h}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {(Object.keys(SITUACOES_LEAD) as SituacaoLead[]).map((s) => (
              <TableRow key={s}>
                <TableCell className="font-medium">{SITUACOES_LEAD[s]}</TableCell>
                <TableCell className="tabular-nums">{num(dados[s].total)}</TableCell>
                <TableCell className="tabular-nums">{num(dados[s].metaAds)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <MimoRecolhivel titulo="Como a situação é definida">
        <p className="text-muted-foreground">
          Situação de hoje dos leads que entraram no período. Os filtros de campanha e origem não se
          aplicam. Parado: já atendido ou em negociação, sem mensagem há mais de {DIAS_LEAD_PARADO}{" "}
          dias.{" "}
          {comPedidos
            ? "Cliente: pedido confirmado no Tira-pedido ou fechamento registrado no lead."
            : "Pedidos indisponíveis: Cliente considera só o fechamento registrado no lead."}
        </p>
      </MimoRecolhivel>
    </section>
  );
}
