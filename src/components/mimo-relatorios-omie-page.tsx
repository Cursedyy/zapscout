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
import { MimoSkuClientesLista } from "./mimo-sku-clientes-lista";
import { MimoNotasLiquidasLista } from "./mimo-notas-liquidas-lista";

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
            <MimoNotasLiquidasLista
              linhas={notas.data.linhas}
              totais={notas.data.totais}
              parciais={notas.data.parciais}
              limite={notas.data.limite}
              onCsv={() =>
                baixar(
                  csvNotasLiquidas(notas.data.linhas),
                  `mimo-notas-${periodo.inicio}-${periodo.fim}.csv`,
                )
              }
            />
          )}
        </TabsContent>
        <TabsContent value="sku" className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">{datas}</div>
            <div className="grid gap-1.5">
              <Label htmlFor="omie-vendedor">Vendedor</Label>
              <Select value={vendedor} onValueChange={setVendedor}>
                <SelectTrigger id="omie-vendedor" className="h-10">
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
              {sku.data.parciaisSemDetalhe > 0 && (
                <MimoAviso tom="atencao" role="alert">
                  {sku.data.parciaisSemDetalhe} NF(s) com devolução parcial sem detalhe de itens no
                  Omie ficaram fora deste indicador.
                </MimoAviso>
              )}
              <MimoSkuClientesLista
                catalogo={sku.data.catalogo}
                linhas={sku.data.linhas}
                onCsv={() =>
                  baixar(
                    csvSkuClientes(sku.data.linhas),
                    `mimo-sku-clientes-${periodo.inicio}-${periodo.fim}.csv`,
                  )
                }
              />
            </>
          )}
        </TabsContent>
      </Tabs>
    </section>
  );
}
