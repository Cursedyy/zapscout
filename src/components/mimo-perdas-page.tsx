import { useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { TrendingDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { perdasMimo, contextoLeadsMimo } from "@/lib/mimo-leads.functions";
import { MOTIVOS_PERDA, resumirPerdas } from "@/lib/mimo-qualidade";
import { cn } from "@/lib/utils";
import { MimoCarregando } from "./mimo-carregando";
import { MimoAviso, MimoCabecalho, MimoIndicador, mimoCartao } from "./mimo-ui";

const COLUNAS: Record<string, string> = {
  ...MOTIVOS_PERDA,
  sem_codigo: "Sem motivo padrão (antigo)",
};

/** `embutido`: dentro de Leads, que já tem o título. */
export function MimoPerdasPage({ embutido = false }: { embutido?: boolean }) {
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const buscar = useServerFn(perdasMimo);
  const ctx = useServerFn(contextoLeadsMimo);
  const filtros = {
    inicio: inicio ? new Date(`${inicio}T00:00:00`).toISOString() : null,
    fim: fim ? new Date(`${fim}T23:59:59.999`).toISOString() : null,
  };
  const valido = !inicio || !fim || inicio <= fim;
  const q = useQuery({
    queryKey: ["mimo-perdas", filtros],
    queryFn: () => buscar({ data: filtros }),
    enabled: valido,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const c = useQuery({ queryKey: ["mimo-leads-contexto"], queryFn: () => ctx() });
  const membros = Object.fromEntries((c.data?.membros ?? []).map((m) => [m.user_id, m.nome]));
  const r = q.data ? resumirPerdas(q.data.linhas) : null;
  const motivos = r ? Object.keys(COLUNAS).filter((k) => r.geral[k]) : [];
  return (
    <section
      className={
        embutido ? "mt-4 space-y-6" : "mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8"
      }
    >
      {!embutido && (
        <MimoCabecalho
          faixa="Comercial"
          titulo="Motivos de perda"
          icon={TrendingDown}
          descricao={
            q.data?.papel === "vendedor"
              ? "Você vê apenas os leads atribuídos a você."
              : "Por que os leads foram perdidos, no total e por vendedor."
          }
        />
      )}
      <div className={cn(mimoCartao, "space-y-3")}>
        <div className="flex flex-wrap gap-3">
          <label className="grid gap-1.5 text-sm">
            Perdidos de
            <Input
              type="date"
              aria-label="Perdidos de"
              value={inicio}
              onChange={(e) => setInicio(e.target.value)}
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            até
            <Input
              type="date"
              aria-label="Perdidos até"
              value={fim}
              onChange={(e) => setFim(e.target.value)}
            />
          </label>
        </div>
        <p className="text-xs text-muted-foreground">
          Data considerada: última alteração do lead perdido.
        </p>
        {!valido && (
          <MimoAviso tom="erro" role="alert">
            A data inicial precisa ser anterior à final.
          </MimoAviso>
        )}
        {q.isFetching && q.data && (
          <p role="status" className="text-sm text-muted-foreground">
            Atualizando perdas…
          </p>
        )}
      </div>
      {q.isPending ? (
        <MimoCarregando />
      ) : q.error ? (
        <MimoAviso tom="erro" role="alert">
          Não foi possível carregar as perdas.
        </MimoAviso>
      ) : !r?.total ? (
        <div className="grid place-items-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
          <div className="max-w-md">
            <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
              <TrendingDown aria-hidden="true" className="size-6" />
            </div>
            <p className="text-sm text-muted-foreground">Nenhum lead perdido no período.</p>
          </div>
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-lg">
              Geral · {r.total} {r.total === 1 ? "lead" : "leads"}
            </h2>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {motivos.map((k) => (
                <MimoIndicador
                  key={k}
                  rotulo={COLUNAS[k]}
                  valor={
                    <>
                      {r.geral[k]}{" "}
                      <span className="font-sans text-sm text-muted-foreground">
                        · {Math.round((r.geral[k] / r.total) * 100)}%
                      </span>
                    </>
                  }
                />
              ))}
            </dl>
          </section>
          <section className="space-y-3">
            <h2 className="text-lg">Por vendedor</h2>
            <div className={cn(mimoCartao, "overflow-x-auto p-0")}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Responsável</TableHead>
                    {motivos.map((k) => (
                      <TableHead key={k}>{COLUNAS[k]}</TableHead>
                    ))}
                    <TableHead>Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {Object.entries(r.porResponsavel).map(([id, m]) => (
                    <TableRow key={id}>
                      <TableCell>
                        {id === "sem" ? "Sem responsável" : membros[id] || "Membro inativo"}
                      </TableCell>
                      {motivos.map((k) => (
                        <TableCell key={k} className="tabular-nums">
                          {m[k] ?? 0}
                        </TableCell>
                      ))}
                      <TableCell className="font-semibold tabular-nums">
                        {Object.values(m).reduce((a, b) => a + b, 0)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>
        </>
      )}
    </section>
  );
}
