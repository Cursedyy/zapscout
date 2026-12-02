import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { NotaLiquida } from "@/lib/mimo-relatorios-omie";
import { MimoIndicador, MimoRecolhivel, mimoCampo } from "./mimo-ui";

type Ordem = "recentes" | "antigas" | "maior" | "cliente";
type Totais = Pick<
  NotaLiquida,
  "totalCentavos" | "freteCentavos" | "descontoCentavos" | "devolvidoCentavos" | "liquidoCentavos"
>;

const dinheiro = (c: number) =>
  (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** "001-00000738" vira "738"; o número completo fica no title. */
const nfCurta = (nf: string) => {
  const numero = nf.split("-").at(-1) ?? nf;
  return /^\d+$/.test(numero) ? String(Number(numero)) : nf;
};
const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const vazio =
  "rounded-2xl border border-dashed border-border bg-card/60 p-6 text-center text-sm text-muted-foreground";

export function filtrarNotasLiquidas(linhas: NotaLiquida[], busca: string, ordem: Ordem) {
  const termo = semAcento(busca.trim());
  const filtradas = termo
    ? linhas.filter((n) => semAcento(`${n.nf} ${n.cliente}`).includes(termo))
    : [...linhas];
  const porData = (a: NotaLiquida, b: NotaLiquida) =>
    a.data.localeCompare(b.data) || a.nf.localeCompare(b.nf, "pt-BR", { numeric: true });
  return filtradas.sort((a, b) =>
    ordem === "antigas"
      ? porData(a, b)
      : ordem === "maior"
        ? b.liquidoCentavos - a.liquidoCentavos || porData(b, a)
        : ordem === "cliente"
          ? a.cliente.localeCompare(b.cliente, "pt-BR") || porData(a, b)
          : porData(b, a),
  );
}

export function somarNotas(linhas: NotaLiquida[]): Totais {
  return linhas.reduce(
    (t, n) => ({
      totalCentavos: t.totalCentavos + n.totalCentavos,
      freteCentavos: t.freteCentavos + n.freteCentavos,
      descontoCentavos: t.descontoCentavos + n.descontoCentavos,
      devolvidoCentavos: t.devolvidoCentavos + n.devolvidoCentavos,
      liquidoCentavos: t.liquidoCentavos + n.liquidoCentavos,
    }),
    {
      totalCentavos: 0,
      freteCentavos: 0,
      descontoCentavos: 0,
      devolvidoCentavos: 0,
      liquidoCentavos: 0,
    },
  );
}

/** Valor que reduz o líquido: zero vira um traço discreto, o resto aparece em vermelho suave. */
function Deducao({ c, forte }: { c: number; forte?: boolean }) {
  if (c === 0) return <span className="text-muted-foreground/60">—</span>;
  return <span className={cn(forte ? "text-destructive" : "text-foreground")}>−{dinheiro(c)}</span>;
}

/** Desconto fiscal: já está dentro do total da NF, então só informa (sem sinal de menos). */
function Informativo({ c }: { c: number }) {
  if (c === 0) return <span className="text-muted-foreground/60">—</span>;
  return <span className="text-muted-foreground">{dinheiro(c)}</span>;
}

const num = "px-2.5 py-2.5 text-right tabular-nums whitespace-nowrap";
const cab = "px-2.5 py-2.5 text-xs font-medium text-muted-foreground";

export function MimoNotasLiquidasLista({
  linhas,
  totais,
  parciais,
  limite,
  onCsv,
}: {
  linhas: NotaLiquida[];
  totais: Totais;
  parciais: NotaLiquida[];
  limite: string;
  onCsv: () => void;
}) {
  const [busca, setBusca] = useState("");
  const [ordem, setOrdem] = useState<Ordem>("recentes");
  const visiveis = useMemo(
    () => filtrarNotasLiquidas(linhas, busca, ordem),
    [linhas, busca, ordem],
  );
  const filtrando = visiveis.length !== linhas.length;
  const rodape = filtrando ? somarNotas(visiveis) : totais;
  const clientes = new Set(linhas.map((n) => n.clienteId)).size;
  const deducoes = totais.freteCentavos + totais.devolvidoCentavos;
  const ticket = linhas.length ? Math.round(totais.liquidoCentavos / linhas.length) : 0;

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MimoIndicador
          rotulo="Líquido no período"
          valor={<span className="text-primary">{dinheiro(totais.liquidoCentavos)}</span>}
        />
        <MimoIndicador rotulo="Total das notas (bruto)" valor={dinheiro(totais.totalCentavos)} />
        <MimoIndicador rotulo="Frete e devoluções descontados" valor={dinheiro(deducoes)} />
        <MimoIndicador
          rotulo={`${linhas.length} ${linhas.length === 1 ? "nota" : "notas"} · ${clientes} ${clientes === 1 ? "cliente" : "clientes"}`}
          valor={
            <>
              {dinheiro(ticket)}
              <span className="ml-1 text-sm text-muted-foreground">/NF</span>
            </>
          }
        />
      </dl>

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid min-w-48 flex-1 gap-1.5">
          <Label htmlFor="notas-busca">Buscar</Label>
          <Input
            id="notas-busca"
            placeholder="Número da NF ou cliente"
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
            <option value="recentes">Mais recentes</option>
            <option value="antigas">Mais antigas</option>
            <option value="maior">Maior líquido</option>
            <option value="cliente">Cliente (A–Z)</option>
          </select>
        </label>
        <Button variant="outline" className="h-10" onClick={onCsv}>
          <Download />
          CSV
        </Button>
      </div>

      {linhas.length === 0 ? (
        <p className={vazio}>Nenhuma NF de venda válida no período.</p>
      ) : visiveis.length === 0 ? (
        <p className={vazio}>Nenhuma nota encontrada para “{busca.trim()}”.</p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full min-w-[46rem] border-collapse text-sm">
              <caption className="sr-only">Notas fiscais de venda e valor líquido</caption>
              <thead className="sticky top-0 z-10 bg-muted/90 backdrop-blur">
                <tr className="border-b border-border text-left">
                  <th scope="col" className={cab}>
                    NF
                  </th>
                  <th scope="col" className={cab}>
                    Data
                  </th>
                  <th scope="col" className={cab}>
                    Cliente
                  </th>
                  <th scope="col" className={cn(cab, "text-right")}>
                    Total
                  </th>
                  <th scope="col" className={cn(cab, "text-right")}>
                    Frete
                  </th>
                  <th scope="col" className={cn(cab, "text-right")}>
                    <abbr
                      title="Desconto da NF (vDesc): já vem abatido do total, por isso não é descontado de novo no líquido."
                      className="no-underline"
                    >
                      Desc. NF*
                    </abbr>
                  </th>
                  <th scope="col" className={cn(cab, "text-right")}>
                    Devolvido
                  </th>
                  <th scope="col" className={cn(cab, "text-right")}>
                    Líquido
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visiveis.map((n) => (
                  <tr key={n.id} className="transition-colors hover:bg-muted/40">
                    <td className="px-3 py-2.5 font-mono text-xs whitespace-nowrap" title={n.nf}>
                      {nfCurta(n.nf)}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums whitespace-nowrap text-muted-foreground">
                      {dataBr(n.data)}
                    </td>
                    <td className="w-full max-w-0 px-3 py-2.5">
                      <span className="block truncate" title={n.cliente}>
                        {n.cliente}
                      </span>
                    </td>
                    <td className={num}>{dinheiro(n.totalCentavos)}</td>
                    <td className={num}>
                      <Deducao c={n.freteCentavos} />
                    </td>
                    <td className={num}>
                      <Informativo c={n.descontoCentavos} />
                    </td>
                    <td className={num}>
                      <Deducao c={n.devolvidoCentavos} forte />
                    </td>
                    <td className={cn(num, "font-semibold")}>{dinheiro(n.liquidoCentavos)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0 bg-muted/90 font-semibold backdrop-blur">
                <tr className="border-t border-border">
                  <th scope="row" colSpan={3} className="px-3 py-3 text-left">
                    {`${filtrando ? "Total filtrado" : "Total"} (${visiveis.length} ${visiveis.length === 1 ? "nota" : "notas"})`}
                  </th>
                  <td className={num}>{dinheiro(rodape.totalCentavos)}</td>
                  <td className={num}>
                    <Deducao c={rodape.freteCentavos} />
                  </td>
                  <td className={num}>
                    <Informativo c={rodape.descontoCentavos} />
                  </td>
                  <td className={num}>
                    <Deducao c={rodape.devolvidoCentavos} forte />
                  </td>
                  <td className={cn(num, "text-primary")}>{dinheiro(rodape.liquidoCentavos)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {parciais.length > 0 && (
        <MimoRecolhivel
          titulo={`${parciais.length} ${parciais.length === 1 ? "nota com devolução parcial ficou" : "notas com devolução parcial ficaram"} fora do total`}
        >
          <p className="text-muted-foreground">
            O Omie não informou o valor exato devolvido. Os valores brutos abaixo são só referência
            e não entram no total.
          </p>
          <ul className="space-y-1">
            {parciais.map((n) => (
              <li key={n.id} className="flex flex-wrap gap-x-2">
                <span className="font-mono text-xs">{n.nf}</span>
                <span>{n.cliente}</span>
                <span className="text-muted-foreground tabular-nums">
                  bruto {dinheiro(n.totalCentavos)}
                </span>
              </li>
            ))}
          </ul>
        </MimoRecolhivel>
      )}
      <p className="text-xs text-muted-foreground">{limite}</p>
    </div>
  );
}
