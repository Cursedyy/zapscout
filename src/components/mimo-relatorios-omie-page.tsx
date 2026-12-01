import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, Loader2, Receipt } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  relatorioNotasLiquidasOmie,
  relatorioSeparacaoOmie,
  relatorioSkuClientesOmie,
} from "@/lib/mimo-relatorios-omie.functions";
import { csvNotasLiquidas, csvSeparacao, csvSkuClientes } from "@/lib/mimo-relatorios-omie";
import { periodoInicialMimo } from "@/lib/mimo-periodo";
import { MimoAviso, MimoCabecalho } from "./mimo-ui";
import { MimoEstoqueAba } from "./mimo-estoque-aba";

const dinheiro = (c: number) =>
  (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const tabela = "overflow-x-auto rounded-2xl border border-border bg-card";
const vazio =
  "rounded-2xl border border-dashed border-border bg-card/60 p-6 text-center text-sm text-muted-foreground";
function baixar(c: string, n: string) {
  const u = URL.createObjectURL(new Blob([c], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = u;
  a.download = n;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
}
class ErroRelatorioOmie extends Error {}
async function resultado<T>(
  consulta: Promise<{ disponivel: false; mensagem: string } | { disponivel: true; resultado: T }>,
) {
  const resposta = await consulta;
  if (!resposta.disponivel) throw new ErroRelatorioOmie(resposta.mensagem);
  return resposta.resultado;
}
function Estado({ q }: { q: { isLoading: boolean; isError: boolean; error: unknown } }) {
  if (q.isLoading)
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        Consultando o Omie…
      </p>
    );
  if (q.isError)
    return (
      <MimoAviso tom="erro" role="alert">
        {q.error instanceof ErroRelatorioOmie
          ? q.error.message
          : "Não foi possível consultar o Omie. Tente novamente em instantes."}
      </MimoAviso>
    );
  return null;
}

export function MimoRelatoriosOmiePage() {
  const sepFn = useServerFn(relatorioSeparacaoOmie),
    notasFn = useServerFn(relatorioNotasLiquidasOmie),
    skuFn = useServerFn(relatorioSkuClientesOmie);
  const [periodo, setPeriodo] = useState(() => periodoInicialMimo(30));
  const [vendedor, setVendedor] = useState("todos");
  const valido =
    periodo.inicio <= periodo.fim &&
    (Date.parse(periodo.fim) - Date.parse(periodo.inicio)) / 86400000 <= 92;
  const sep = useQuery({
    queryKey: ["mimo-omie-separacao"],
    queryFn: () => resultado(sepFn()),
    staleTime: 60000,
  });
  const notas = useQuery({
    queryKey: ["mimo-omie-notas", periodo],
    queryFn: () => resultado(notasFn({ data: { inicio: periodo.inicio, fim: periodo.fim } })),
    enabled: valido,
    staleTime: 60000,
  });
  const sku = useQuery({
    queryKey: ["mimo-omie-sku", periodo, vendedor],
    queryFn: () =>
      resultado(
        skuFn({
          data: {
            inicio: periodo.inicio,
            fim: periodo.fim,
            vendedor: vendedor === "todos" ? undefined : Number(vendedor),
          },
        }),
      ),
    enabled: valido,
    staleTime: 60000,
  });
  const datas = (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="grid gap-1.5">
        <Label htmlFor="omie-i">Início</Label>
        <Input
          id="omie-i"
          type="date"
          value={periodo.inicio}
          onChange={(e) => setPeriodo((p) => ({ ...p, inicio: e.target.value }))}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="omie-f">Fim</Label>
        <Input
          id="omie-f"
          type="date"
          value={periodo.fim}
          onChange={(e) => setPeriodo((p) => ({ ...p, fim: e.target.value }))}
        />
      </div>
    </div>
  );
  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
      <MimoCabecalho
        faixa="Gestão"
        titulo="Relatórios Omie"
        icon={Receipt}
        descricao="Consultas somente leitura. Dados ausentes nunca são estimados."
      />
      <Tabs defaultValue="separacao">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="separacao">Separar estoque</TabsTrigger>
          <TabsTrigger value="notas">Líquido por NF</TabsTrigger>
          <TabsTrigger value="sku">SKU por cliente</TabsTrigger>
          <TabsTrigger value="estoque">Gestão de estoque</TabsTrigger>
        </TabsList>
        <TabsContent value="estoque" className="mt-4">
          <MimoEstoqueAba />
        </TabsContent>
        <TabsContent value="separacao" className="mt-4 space-y-4">
          <Estado q={sep} />
          {sep.data && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm">
                  Etapa: <b>{sep.data.etapa}</b>
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => baixar(csvSeparacao(sep.data.linhas), "mimo-separar-estoque.csv")}
                >
                  <Download />
                  CSV
                </Button>
              </div>
              {sep.data.linhas.length ? (
                <div className={tabela}>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Produto</TableHead>
                        <TableHead>SKU/código</TableHead>
                        <TableHead>Quantidade</TableHead>
                        <TableHead>Pedidos</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sep.data.linhas.map((l) => (
                        <TableRow key={l.sku}>
                          <TableCell>{l.produto}</TableCell>
                          <TableCell>{l.sku}</TableCell>
                          <TableCell className="tabular-nums">
                            {l.quantidade.toLocaleString("pt-BR")}
                          </TableCell>
                          <TableCell className="tabular-nums">{l.pedidos}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className={vazio}>Nenhum pedido nessa etapa.</p>
              )}
            </>
          )}
        </TabsContent>
        <TabsContent value="notas" className="mt-4 space-y-4">
          {datas}
          {!valido && (
            <MimoAviso tom="erro" role="alert">
              Escolha até 93 dias.
            </MimoAviso>
          )}
          <Estado q={notas} />
          {notas.data && (
            <>
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    baixar(
                      csvNotasLiquidas(notas.data.linhas),
                      `mimo-notas-${periodo.inicio}-${periodo.fim}.csv`,
                    )
                  }
                >
                  <Download />
                  CSV
                </Button>
              </div>
              <div className={tabela}>
                <Table>
                  <TableHeader>
                    <TableRow>
                      {[
                        "NF",
                        "Data",
                        "Cliente",
                        "Total",
                        "Frete",
                        "Desconto",
                        "Devolvido",
                        "Líquido",
                      ].map((h) => (
                        <TableHead key={h}>{h}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {notas.data.linhas.map((n) => (
                      <TableRow key={n.id}>
                        <TableCell>{n.nf}</TableCell>
                        <TableCell>{n.data.split("-").reverse().join("/")}</TableCell>
                        <TableCell>{n.cliente}</TableCell>
                        <TableCell className="tabular-nums">{dinheiro(n.totalCentavos)}</TableCell>
                        <TableCell className="tabular-nums">{dinheiro(n.freteCentavos)}</TableCell>
                        <TableCell className="tabular-nums">
                          {dinheiro(n.descontoCentavos)}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {dinheiro(n.devolvidoCentavos)}
                        </TableCell>
                        <TableCell className="font-medium tabular-nums">
                          {dinheiro(n.liquidoCentavos)}
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow className="bg-muted/50 font-semibold tabular-nums">
                      <TableCell colSpan={3}>Totais</TableCell>
                      <TableCell>{dinheiro(notas.data.totais.totalCentavos)}</TableCell>
                      <TableCell>{dinheiro(notas.data.totais.freteCentavos)}</TableCell>
                      <TableCell>{dinheiro(notas.data.totais.descontoCentavos)}</TableCell>
                      <TableCell>{dinheiro(notas.data.totais.devolvidoCentavos)}</TableCell>
                      <TableCell>{dinheiro(notas.data.totais.liquidoCentavos)}</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
              {notas.data.parciais.length > 0 && (
                <section
                  aria-label="Devoluções parciais sem valor exato"
                  className="rounded-xl border border-accent-foreground/20 bg-accent/60 p-4"
                >
                  <h3 className="text-base">Devoluções parciais fora do total</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    O Omie não informou o valor monetário exato devolvido. Os valores brutos abaixo
                    são apenas referência e não entram no total principal.
                  </p>
                  <ul className="mt-2 space-y-1 text-sm">
                    {notas.data.parciais.map((n) => (
                      <li key={n.id}>
                        {n.nf} · {n.cliente} · bruto {dinheiro(n.totalCentavos)} — devolução parcial
                        sem detalhe de valor no Omie
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <p className="text-sm text-muted-foreground">{notas.data.limite}</p>
            </>
          )}
        </TabsContent>
        <TabsContent value="sku" className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">{datas}</div>
            <div className="grid gap-1.5">
              <Label>Vendedor</Label>
              <Select value={vendedor} onValueChange={setVendedor}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  {sku.data?.vendedores.map((v) => (
                    <SelectItem key={v.codigo} value={String(v.codigo)}>
                      {v.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <Estado q={sku} />
          {sku.data && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm">
                  Catálogo vendido no período: <b>{sku.data.catalogo} SKUs</b>
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    baixar(
                      csvSkuClientes(sku.data.linhas),
                      `mimo-sku-clientes-${periodo.inicio}-${periodo.fim}.csv`,
                    )
                  }
                >
                  <Download />
                  CSV
                </Button>
              </div>
              {sku.data.parciaisSemDetalhe > 0 && (
                <MimoAviso tom="atencao" role="alert">
                  {sku.data.parciaisSemDetalhe} NF(s) com devolução parcial sem detalhe de itens no
                  Omie ficaram fora deste indicador.
                </MimoAviso>
              )}
              {sku.data.linhas.length ? (
                <div className={tabela}>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Cliente</TableHead>
                        <TableHead>Comprados</TableHead>
                        <TableHead>Catálogo</TableHead>
                        <TableHead>Não compra</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sku.data.linhas.map((l) => (
                        <TableRow key={l.clienteId}>
                          <TableCell>{l.cliente}</TableCell>
                          <TableCell className="tabular-nums">{l.comprados}</TableCell>
                          <TableCell className="tabular-nums">{l.totalCatalogo}</TableCell>
                          <TableCell className="max-w-xl whitespace-normal">
                            {l.naoCompra.length
                              ? l.naoCompra.map((p) => `${p.sku} — ${p.produto}`).join(", ")
                              : "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className={vazio}>Nenhum cliente com NF válida no período.</p>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
    </section>
  );
}
