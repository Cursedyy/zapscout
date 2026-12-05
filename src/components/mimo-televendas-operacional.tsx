import { useState } from "react";
import {
  calcularIndicadoresTelevendas,
  indicadoresTelevendasSchema,
  type IndicadoresTelevendas,
} from "@/lib/mimo-televendas-indicadores";
import {
  indicadoresVazios,
  periodosTelevendas,
  type MetasTelevendas,
  type OperacionalTelevendas,
} from "@/lib/mimo-televendas";
import { formatarDecimalDre } from "@/lib/mimo-televendas-dre";
import { dec, str } from "@/lib/mimo-arvore";
import { CampoDecimalTele } from "./mimo-televendas-editor";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

const campos: Record<keyof IndicadoresTelevendas, string> = {
  faturamento: "Vendas de pedidos (R$)",
  clientes: "Clientes únicos",
  capturados: "Leads capturados",
  qualificados: "Leads qualificados",
  convertidos: "Leads convertidos",
};
const numero = (v: string | number | null) => (v === null ? "—" : formatarDecimalDre(String(v)));
const taxa = (v: string | null) =>
  v === null ? "—" : `${formatarDecimalDre(str(dec(v) * 100n))}%`;
export function MimoTelevendasOperacional({
  competencia,
  operacional,
  metas,
  alterar,
}: {
  competencia: string;
  operacional: OperacionalTelevendas | null;
  metas: MetasTelevendas;
  alterar?: (m: MetasTelevendas) => void;
}) {
  const [tipo, setTipo] = useState<"mes" | "semana" | "dia">("mes"),
    [chave, setChave] = useState(`mes:${competencia}`);
  const periodos = periodosTelevendas(competencia),
    meta = metas[chave] ?? indicadoresVazios();
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">Indicadores operacionais e acompanhamento de leads</h2>
      <p className="text-sm text-muted-foreground">
        Vendas de pedidos por criação, excluindo rascunhos, cancelamentos e amostras. Clientes
        únicos por lead em cada período; não somamos únicos diários. Leads pela coorte de entrada,
        com conversões confirmadas na competência. Estes números não preenchem a DRE.
      </p>
      {alterar && (
        <details className="rounded border p-4">
          <summary className="cursor-pointer font-medium">Editar metas por período</summary>
          <label className="my-3 grid gap-1">
            Período da meta
            <select
              className="rounded border bg-background p-2"
              value={chave}
              onChange={(e) => setChave(e.target.value)}
            >
              {periodos.map((p) => (
                <option key={p.chave} value={p.chave}>
                  {p.tipo} · {p.inicio} a {p.fim}
                </option>
              ))}
            </select>
          </label>
          <p className="mb-3 text-sm">
            Informe cada meta explicitamente. Metas mensais não são distribuídas automaticamente.
          </p>
          <div key={chave} className="grid gap-3 sm:grid-cols-2">
            {Object.entries(campos).map(([k, label]) => (
              <CampoDecimalTele
                key={k}
                rotulo={label}
                valor={meta[k as keyof IndicadoresTelevendas]}
                inteiro={k !== "faturamento"}
                alterar={(v) =>
                  alterar({
                    ...metas,
                    [chave]: {
                      ...meta,
                      [k]: v === null ? null : k === "faturamento" ? v : Number(v),
                    },
                  })
                }
              />
            ))}
          </div>
        </details>
      )}
      <label className="flex items-center gap-2">
        Exibir
        <select
          className="rounded border bg-background p-2"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as typeof tipo)}
        >
          <option value="mes">Mês</option>
          <option value="semana">Semanas</option>
          <option value="dia">Dias</option>
        </select>
      </label>
      {!operacional && (
        <p role="status">
          Indicadores operacionais indisponíveis. Ausência de consulta não significa zero.
        </p>
      )}
      {periodos
        .filter((p) => p.tipo === tipo)
        .map((p) => {
          const metaValidada = indicadoresTelevendasSchema.safeParse(
            metas[p.chave] ?? indicadoresVazios(),
          );
          const op = operacional?.find((o) => o.chave === p.chave),
            dados = calcularIndicadoresTelevendas({
              competencia,
              orcado: metaValidada.success ? metaValidada.data : indicadoresVazios(),
              realizado: op?.realizado ?? indicadoresVazios(),
            });
          return (
            <div key={p.chave} className="rounded border p-3">
              <h3 className="font-semibold">
                {p.inicio} a {p.fim}
              </h3>
              {!metaValidada.success && (
                <p role="alert">Corrija as metas inválidas deste período.</p>
              )}
              {!!op?.pedidosSemCliente && (
                <p role="status">
                  Há pedidos sem cliente identificado. Clientes e ticket médio estão indisponíveis.
                </p>
              )}
              <Table>
                <TableHeader>
                  <TableRow>
                    {["Indicador", "Meta", "Realizado", "Cobertura", "Desvio"].map((t) => (
                      <TableHead key={t}>{t}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {Object.entries(campos).map(([k, label]) => {
                    const d = dados[k as keyof IndicadoresTelevendas];
                    return (
                      <TableRow key={k}>
                        <TableCell>{label}</TableCell>
                        <TableCell>{numero(d.orcado)}</TableCell>
                        <TableCell>{numero(d.realizado)}</TableCell>
                        <TableCell>{taxa(d.cobertura)}</TableCell>
                        <TableCell>{numero(d.desvio)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <p className="my-2 text-sm">Ticket médio realizado: R$ {numero(dados.ticketMedio)}</p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Taxa</TableHead>
                    <TableHead>Planejada</TableHead>
                    <TableHead>Realizada</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(
                    [
                      ["conversao", "Convertidos / capturados"],
                      ["qualificacao", "Qualificados / capturados"],
                      ["fechamento", "Convertidos / qualificados"],
                    ] as const
                  ).map(([k, t]) => (
                    <TableRow key={k}>
                      <TableCell>{t}</TableCell>
                      <TableCell>{taxa(dados.taxasPlanejadas[k])}</TableCell>
                      <TableCell>{taxa(dados.taxasRealizadas[k])}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          );
        })}
    </section>
  );
}
