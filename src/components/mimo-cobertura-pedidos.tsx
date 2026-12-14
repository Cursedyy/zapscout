import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Gauge } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { coberturaPedidosMimo } from "@/lib/mimo-cobertura-pedidos.functions";
import { dinheiro } from "@/lib/mimo-pedido";
import { cn } from "@/lib/utils";
import { MimoAviso, MimoIndicador, mimoCartao } from "./mimo-ui";

const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const dia = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const percentual = (v: number | null) =>
  v === null ? "—" : v.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 });

/** Capturado x atendido e o que falta faturar, por cliente e por produto. */
export function MimoCoberturaPedidos() {
  const fn = useServerFn(coberturaPedidosMimo);
  const [inicio, setInicio] = useState(() => `${hoje().slice(0, 8)}01`);
  const [fim, setFim] = useState(hoje);
  const [visao, setVisao] = useState<"cliente" | "produto">("cliente");
  const valido = !!inicio && !!fim && inicio <= fim;
  const q = useQuery({
    queryKey: ["mimo-cobertura-pedidos", inicio, fim],
    queryFn: () => fn({ data: { inicio, fim } }),
    enabled: valido,
    placeholderData: keepPreviousData,
  });
  const d = q.data;
  return (
    <section aria-label="Cobertura de pedidos" className={cn(mimoCartao, "mt-6 space-y-4")}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h2 className="flex items-center gap-2 text-lg">
            <Gauge aria-hidden="true" className="size-5 text-primary" />
            Cobertura de pedidos
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Pedidos criados no período. Capturado: confirmados, faturados, enviados e entregues.
            Atendido: faturados, enviados e entregues. Pendência: confirmados ainda não faturados.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="grid gap-1 text-xs">
            De
            <Input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
          </label>
          <label className="grid gap-1 text-xs">
            Até
            <Input type="date" value={fim} onChange={(e) => setFim(e.target.value)} />
          </label>
        </div>
      </header>
      {!valido ? (
        <MimoAviso tom="erro" role="alert">
          Escolha um período válido.
        </MimoAviso>
      ) : q.isError ? (
        <MimoAviso tom="erro" role="alert">
          Não foi possível carregar a cobertura dos pedidos.
        </MimoAviso>
      ) : !d ? (
        <p className="text-sm text-muted-foreground" role="status">
          Carregando…
        </p>
      ) : (
        <>
          <dl
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            aria-label="Indicadores de cobertura"
          >
            <MimoIndicador
              rotulo={`Capturado · ${d.qtd.capturados} pedidos`}
              valor={dinheiro(d.capturado)}
            />
            <MimoIndicador
              rotulo={`Atendido · ${d.qtd.atendidos} pedidos`}
              valor={dinheiro(d.atendido)}
            />
            <MimoIndicador rotulo="Cobertura" valor={percentual(d.cobertura)} />
            <MimoIndicador
              rotulo={`Pendência · ${d.qtd.pendentes} pedidos`}
              valor={dinheiro(d.pendencia)}
            />
          </dl>
          {d.amostras.qtd > 0 && (
            <p className="text-xs text-muted-foreground">
              Inclui {d.amostras.qtd} {d.amostras.qtd === 1 ? "pedido" : "pedidos"} de amostra (
              {dinheiro(d.amostras.valor)}), que não {d.amostras.qtd === 1 ? "conta" : "contam"}{" "}
              como venda.
            </p>
          )}
          {d.qtd.pendentes === 0 ? (
            <p className="rounded-xl border border-dashed border-border bg-card/60 px-4 py-6 text-center text-sm text-muted-foreground">
              Nenhum pedido pendente de faturamento no período.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium">Pendentes para faturar</h3>
                <div className="flex gap-2" role="group" aria-label="Ver pendências">
                  <Button
                    size="sm"
                    variant={visao === "cliente" ? "default" : "outline"}
                    aria-pressed={visao === "cliente"}
                    onClick={() => setVisao("cliente")}
                  >
                    Por cliente
                  </Button>
                  <Button
                    size="sm"
                    variant={visao === "produto" ? "default" : "outline"}
                    aria-pressed={visao === "produto"}
                    onClick={() => setVisao("produto")}
                  >
                    Por produto
                  </Button>
                </div>
              </div>
              <div className="overflow-x-auto">
                {visao === "cliente" ? (
                  <Table aria-label="Pendências por cliente">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Cliente</TableHead>
                        <TableHead>Pedidos</TableHead>
                        <TableHead>Mais antigo</TableHead>
                        <TableHead className="text-right">Valor pendente</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {d.porCliente.map((c) => (
                        <TableRow key={c.cliente}>
                          <TableCell className="font-medium">{c.cliente}</TableCell>
                          <TableCell className="tabular-nums">
                            {c.pedidos.map((p) => (p.numero ? `#${p.numero}` : "s/ nº")).join(", ")}
                          </TableCell>
                          <TableCell className="tabular-nums">{dia(c.desde)}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {dinheiro(c.valor)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <Table aria-label="Pendências por produto">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Produto</TableHead>
                        <TableHead className="text-right">Quantidade</TableHead>
                        <TableHead className="text-right">Clientes</TableHead>
                        <TableHead className="text-right">Valor dos itens</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {d.porProduto.map((p) => (
                        <TableRow key={p.codigo || p.nome}>
                          <TableCell>
                            <span className="font-medium">{p.nome}</span>
                            {p.codigo && (
                              <span className="block text-xs text-muted-foreground">
                                {p.codigo}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{p.quantidade}</TableCell>
                          <TableCell className="text-right tabular-nums">{p.clientes}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {dinheiro(p.valor)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
              {visao === "produto" && (
                <p className="text-xs text-muted-foreground">
                  Quantidade inclui brindes. Valor dos itens é antes do desconto geral do pedido e
                  sem frete, por isso a soma pode diferir da pendência.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
