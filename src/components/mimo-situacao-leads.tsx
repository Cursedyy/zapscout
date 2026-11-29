import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DIAS_LEAD_PARADO, SITUACOES_LEAD, type ContagemSituacao, type SituacaoLead } from "@/lib/mimo-situacao-lead";

const num = (v: number) => v.toLocaleString("pt-BR");

export function MimoSituacaoLeads({ dados, comPedidos }: { dados: ContagemSituacao; comPedidos: boolean }) {
  return (
    <section aria-labelledby="situacao-leads" className="mt-8">
      <h2 id="situacao-leads" className="font-medium">Situação dos leads do período</h2>
      <div className="mt-2 overflow-x-auto">
        <Table aria-label="Situação dos leads do período">
          <TableHeader>
            <TableRow>
              {["Situação", "Todos os leads", "Vindos do Meta Ads"].map((h) => <TableHead key={h}>{h}</TableHead>)}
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
      <p className="mt-2 text-xs text-muted-foreground">
        Leads que entraram no período. Parado: já atendido ou em negociação, sem mensagem há mais de {DIAS_LEAD_PARADO} dias. Respostas e pedidos contam dentro do período.{" "}
        {comPedidos
          ? "Cliente: pedido confirmado no Tira-pedido ou fechamento registrado no lead."
          : "Seu perfil não acessa pedidos: Cliente considera só o fechamento registrado no lead."}
      </p>
    </section>
  );
}
