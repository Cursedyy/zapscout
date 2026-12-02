import { useMemo, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { indicadorSkuClientes } from "@/lib/mimo-relatorios-omie";
import { MimoIndicador, mimoCampo } from "./mimo-ui";

type LinhaSku = ReturnType<typeof indicadorSkuClientes>[number];
type Ordem = "mais" | "menos" | "nome";

const vazio =
  "rounded-2xl border border-dashed border-border bg-card/60 p-6 text-center text-sm text-muted-foreground";

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export const coberturaSku = (l: Pick<LinhaSku, "comprados" | "totalCatalogo">) =>
  l.totalCatalogo > 0 ? Math.round((l.comprados / l.totalCatalogo) * 100) : 0;

export function ordenarSkuClientes(linhas: LinhaSku[], busca: string, ordem: Ordem) {
  const termo = semAcento(busca.trim());
  const filtradas = termo
    ? linhas.filter((l) => semAcento(l.cliente).includes(termo))
    : [...linhas];
  return filtradas.sort((a, b) =>
    ordem === "nome"
      ? a.cliente.localeCompare(b.cliente, "pt-BR")
      : ordem === "mais"
        ? b.comprados - a.comprados || a.cliente.localeCompare(b.cliente, "pt-BR")
        : a.comprados - b.comprados || a.cliente.localeCompare(b.cliente, "pt-BR"),
  );
}

function Cobertura({ l }: { l: LinhaSku }) {
  const pct = coberturaSku(l);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div
        role="meter"
        aria-label={`Cobertura do catálogo: ${l.comprados} de ${l.totalCatalogo} SKUs`}
        aria-valuemin={0}
        aria-valuemax={l.totalCatalogo}
        aria-valuenow={l.comprados}
        className="h-2 w-full min-w-16 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <span className="shrink-0 text-sm tabular-nums">
        <b>{l.comprados}</b>
        <span className="text-muted-foreground"> de {l.totalCatalogo}</span>
        <span className="ml-1.5 inline-block w-10 text-right text-xs text-muted-foreground">
          {pct}%
        </span>
      </span>
    </div>
  );
}

function LinhaCliente({ l }: { l: LinhaSku }) {
  const falta = l.naoCompra.length;
  return (
    <li>
      <details className="group">
        <summary
          className={cn(
            "grid cursor-pointer list-none items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:grid-cols-[minmax(0,1fr)_minmax(12rem,16rem)_10rem] [&::-webkit-details-marker]:hidden",
            falta === 0 && "cursor-default",
          )}
        >
          <span className="min-w-0 truncate font-medium" title={l.cliente}>
            {l.cliente}
          </span>
          <Cobertura l={l} />
          <span className="flex items-center justify-between gap-2 text-sm text-muted-foreground md:justify-end">
            {falta ? (
              <>
                {falta} {falta === 1 ? "SKU" : "SKUs"} a oferecer
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 shrink-0 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                />
              </>
            ) : (
              "Compra o catálogo todo"
            )}
          </span>
        </summary>
        {falta > 0 && (
          <div className="border-t border-border bg-muted/30 px-4 py-3">
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Não comprou no período
            </p>
            <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {l.naoCompra.map((p) => (
                <li
                  key={p.sku}
                  className="flex min-w-0 items-baseline gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm"
                >
                  <code className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                    {p.sku}
                  </code>
                  <span className="min-w-0 truncate" title={p.produto}>
                    {p.produto}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </details>
    </li>
  );
}

export function MimoSkuClientesLista({
  catalogo,
  linhas,
  onCsv,
}: {
  catalogo: number;
  linhas: LinhaSku[];
  onCsv: () => void;
}) {
  const [busca, setBusca] = useState("");
  const [ordem, setOrdem] = useState<Ordem>("mais");
  const visiveis = useMemo(() => ordenarSkuClientes(linhas, busca, ordem), [linhas, busca, ordem]);
  const media = linhas.length
    ? Math.round(linhas.reduce((s, l) => s + coberturaSku(l), 0) / linhas.length)
    : 0;
  const soUm = linhas.filter((l) => l.comprados <= 1).length;

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MimoIndicador rotulo="Catálogo vendido no período" valor={`${catalogo} SKUs`} />
        <MimoIndicador rotulo="Clientes com NF" valor={linhas.length} />
        <MimoIndicador rotulo="Cobertura média do catálogo" valor={`${media}%`} />
        <MimoIndicador rotulo="Compraram só 1 SKU" valor={soUm} />
      </dl>

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid min-w-48 flex-1 gap-1.5">
          <Label htmlFor="sku-busca">Buscar cliente</Label>
          <Input
            id="sku-busca"
            placeholder="Nome ou razão social"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <label className="grid gap-1.5 text-sm font-medium">
          Ordenar
          <select
            className={cn(mimoCampo, "h-10 font-normal")}
            value={ordem}
            onChange={(e) => setOrdem(e.target.value as Ordem)}
          >
            <option value="mais">Mais SKUs comprados</option>
            <option value="menos">Menos SKUs comprados</option>
            <option value="nome">Nome do cliente</option>
          </select>
        </label>
        <Button variant="outline" className="h-10" onClick={onCsv}>
          <Download />
          CSV
        </Button>
      </div>

      {linhas.length === 0 ? (
        <p className={vazio}>Nenhum cliente com NF válida no período.</p>
      ) : visiveis.length === 0 ? (
        <p className={vazio}>Nenhum cliente encontrado para “{busca.trim()}”.</p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div
            aria-hidden="true"
            className="hidden gap-x-4 border-b border-border bg-muted/40 px-4 py-2.5 text-xs font-medium text-muted-foreground md:grid md:grid-cols-[minmax(0,1fr)_minmax(12rem,16rem)_10rem]"
          >
            <span>Cliente</span>
            <span>SKUs comprados</span>
            <span className="text-right">Não compra</span>
          </div>
          <ul aria-label="Clientes e SKUs" className="divide-y divide-border">
            {visiveis.map((l) => (
              <LinhaCliente key={l.clienteId} l={l} />
            ))}
          </ul>
          <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
            {visiveis.length === linhas.length
              ? `${linhas.length} ${linhas.length === 1 ? "cliente" : "clientes"}`
              : `${visiveis.length} de ${linhas.length} clientes`}{" "}
            · clique em um cliente para ver os SKUs que ele não comprou
          </p>
        </div>
      )}
    </div>
  );
}
