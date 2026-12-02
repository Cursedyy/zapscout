import { useMemo, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { LinhaSeparacao } from "@/lib/mimo-relatorios-omie";
import { MimoIndicador } from "./mimo-ui";

type Embalagem = "display" | "caixa" | "unidade";
const GRUPOS = ["Barrinhas", "Misturas mágicas", "Geleias", "Temperinhos", "Outros itens"] as const;

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const vazio =
  "rounded-2xl border border-dashed border-border bg-card/60 p-6 text-center text-sm text-muted-foreground";

/** Lê só o nome do produto no Omie; nada é presumido além do que está escrito nele. */
function classificar(produto: string): { grupo: (typeof GRUPOS)[number]; embalagem: Embalagem } {
  const n = semAcento(produto);
  const embalagem: Embalagem = /\bdisplay\b/.test(n)
    ? "display"
    : /\bcx\b|\bcaixa\b/.test(n)
      ? "caixa"
      : "unidade";
  const grupo = /\bbarra\b/.test(n)
    ? "Barrinhas"
    : /\bmistura\b/.test(n)
      ? "Misturas mágicas"
      : /\bgeleia\b/.test(n)
        ? "Geleias"
        : /\btemperinho\b/.test(n)
          ? "Temperinhos"
          : "Outros itens";
  return { grupo, embalagem };
}

const ROTULO: Record<Embalagem, [string, string]> = {
  display: ["display", "displays"],
  caixa: ["caixa", "caixas"],
  unidade: ["unidade", "unidades"],
};
const plural = (n: number, e: Embalagem) => ROTULO[e][n === 1 ? 0 : 1];

function LinhaProduto({ l, embalagem }: { l: LinhaSeparacao; embalagem: Embalagem }) {
  const qtd = l.quantidade.toLocaleString("pt-BR");
  return (
    <li>
      <details className="group">
        <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:grid-cols-[minmax(0,1fr)_8rem_9rem] [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-baseline gap-2">
            <code className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
              {l.codigo || l.sku}
            </code>
            <span className="min-w-0 truncate font-medium" title={l.produto}>
              {l.produto}
            </span>
          </span>
          <span className="text-right tabular-nums">
            <span className="font-display text-xl font-semibold">{qtd}</span>{" "}
            <span className="text-xs text-muted-foreground">{plural(l.quantidade, embalagem)}</span>
          </span>
          <span className="col-span-2 flex items-center justify-end gap-1.5 text-sm text-muted-foreground sm:col-span-1">
            em {l.pedidos} {l.pedidos === 1 ? "pedido" : "pedidos"}
            <ChevronDown
              aria-hidden="true"
              className="size-4 shrink-0 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
            />
          </span>
        </summary>
        <div className="border-t border-border bg-muted/30 px-4 py-3">
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Quantidade por pedido do Omie
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {l.porPedido.map((p) => (
              <li
                key={p.pedido}
                className="rounded-lg border border-border bg-card px-2.5 py-1 text-sm tabular-nums"
              >
                <span className="text-muted-foreground">Pedido </span>
                <b>{p.pedido}</b>
                <span className="text-muted-foreground"> · </span>
                {p.quantidade.toLocaleString("pt-BR")}
              </li>
            ))}
          </ul>
        </div>
      </details>
    </li>
  );
}

export function MimoSeparacaoLista({
  etapa,
  linhas,
  pedidosNaEtapa,
  onCsv,
}: {
  etapa: string;
  linhas: LinhaSeparacao[];
  pedidosNaEtapa: number;
  onCsv: () => void;
}) {
  const [busca, setBusca] = useState("");
  const classificadas = useMemo(
    () => linhas.map((l) => ({ l, ...classificar(l.produto) })),
    [linhas],
  );
  const soma = (e: Embalagem) =>
    classificadas.filter((c) => c.embalagem === e).reduce((s, c) => s + c.l.quantidade, 0);
  const termo = semAcento(busca.trim());
  const visiveis = termo
    ? classificadas.filter((c) =>
        semAcento(`${c.l.codigo} ${c.l.sku} ${c.l.produto}`).includes(termo),
      )
    : classificadas;
  const grupos = GRUPOS.map((g) => ({ g, itens: visiveis.filter((c) => c.grupo === g) })).filter(
    (x) => x.itens.length,
  );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Pedidos na etapa <b className="text-foreground">{etapa}</b> do Omie, somados por produto.
      </p>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MimoIndicador rotulo="Pedidos para separar" valor={pedidosNaEtapa} />
        <MimoIndicador rotulo="Displays" valor={soma("display").toLocaleString("pt-BR")} />
        <MimoIndicador rotulo="Caixas fechadas" valor={soma("caixa").toLocaleString("pt-BR")} />
        <MimoIndicador rotulo="Unidades avulsas" valor={soma("unidade").toLocaleString("pt-BR")} />
      </dl>

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid min-w-48 flex-1 gap-1.5">
          <Label htmlFor="separacao-busca">Buscar produto</Label>
          <Input
            id="separacao-busca"
            placeholder="Nome ou código"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <Button variant="outline" className="h-10" onClick={onCsv}>
          <Download />
          CSV
        </Button>
      </div>

      {linhas.length === 0 ? (
        <p className={vazio}>Nenhum pedido nessa etapa.</p>
      ) : grupos.length === 0 ? (
        <p className={vazio}>Nenhum produto encontrado para “{busca.trim()}”.</p>
      ) : (
        grupos.map(({ g, itens }) => (
          <section
            key={g}
            aria-label={g}
            className="overflow-hidden rounded-2xl border border-border bg-card"
          >
            <h3 className="flex items-baseline justify-between gap-3 border-b border-border bg-muted/40 px-4 py-2.5 text-sm font-semibold">
              {g}
              <span className="text-xs font-normal text-muted-foreground">
                {itens.length} {itens.length === 1 ? "produto" : "produtos"}
              </span>
            </h3>
            <ul className="divide-y divide-border">
              {itens.map((c) => (
                <LinhaProduto key={c.l.sku} l={c.l} embalagem={c.embalagem} />
              ))}
            </ul>
          </section>
        ))
      )}
      {linhas.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Clique em um produto para ver a quantidade de cada pedido. Quantidades na unidade do
          cadastro do Omie (display, caixa ou unidade, conforme o nome do produto).
        </p>
      )}
    </div>
  );
}
