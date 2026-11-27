import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { dinheiro, responsavelDoPedido, STATUS, type PedidoSalvo } from "@/lib/mimo-pedido";
import { listarPedidosMimo } from "@/lib/mimo-pedido.functions";
import { tiraOptions } from "@/lib/mimo-tira.queries";
import { filtroPedidosSchema, opcoesStatus, totalPaginas } from "@/lib/mimo-tira-regras";
import { ORIGENS } from "@/lib/mimo-leads";
import { MimoVendasVendedor } from "@/components/mimo-vendas-vendedor";
import { PAPEIS_VENDAS_VENDEDOR } from "@/lib/mimo-vendas-vendedor.functions";
import { MimoOmieOperacaoPedido } from "./mimo-omie-operacao-pedido";

const filtroInicial = filtroPedidosSchema.parse({
  pagina: 1,
  porPagina: 10,
  ordem: "atualizado_desc",
  incluirContexto: true,
});
const dataAtualizacao = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
const dataFaturamento = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });

export function MimoPainelPedidos({ integrado = false }: { integrado?: boolean }) {
  const [filtro, setFiltro] = useState(filtroInicial);
  const [rascunhoFiltro, setRascunhoFiltro] = useState(filtroInicial);
  const [erroFiltro, setErroFiltro] = useState("");
  const listar = useServerFn(listarPedidosMimo);
  const contexto = useQuery(tiraOptions);
  const tira = contexto.data;
  const podeFaturar =
    !contexto.isError &&
    !!tira?.disponivel &&
    opcoesStatus(tira.papel, "confirmado").includes("faturado");
  const pedidos = useQuery({
    queryKey: ["mimo-painel-pedidos", tira?.empresaId, tira?.usuarioId, tira?.papel, filtro],
    queryFn: () => listar({ data: filtro }),
    enabled: !!tira && !contexto.isError,
  });
  const [envioOmie, setEnvioOmie] = useState<PedidoSalvo | null>(null);
  const paginas = totalPaginas(pedidos.data?.total ?? 0, filtro.porPagina);
  useEffect(() => {
    if (pedidos.data && !pedidos.isError && filtro.pagina > paginas)
      setFiltro((atual) => ({ ...atual, pagina: paginas }));
  }, [pedidos.data, pedidos.isError, filtro.pagina, paginas]);
  const tituloLista = useRef<HTMLHeadingElement>(null);
  const TituloPainel = integrado ? "h2" : "h1";
  const TituloLista = integrado ? "h3" : "h2";
  return (
    <section className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <TituloPainel className={integrado ? "text-2xl" : "text-3xl"}>
          Painel de pedidos
        </TituloPainel>
        <Button asChild>
          <Link to="/mimo/tira-pedido" search={{}}>
            <ClipboardList /> Abrir Tira-pedido
          </Link>
        </Button>
      </header>
      <p className="mt-2 text-sm text-muted-foreground">
        Pedidos registrados no Tira-pedido MiMo, conforme seu acesso. O período considera a data de
        criação. Esta lista não sincroniza pedidos externos do OMIE.
      </p>
      {!!tira && (PAPEIS_VENDAS_VENDEDOR as readonly string[]).includes(tira.papel) && <MimoVendasVendedor />}

      <form
        aria-label="Filtros dos pedidos"
        className="mt-5 grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(event) => {
          event.preventDefault();
          const resultado = filtroPedidosSchema.safeParse({ ...rascunhoFiltro, pagina: 1 });
          if (!resultado.success) {
            setErroFiltro(resultado.error.issues[0]?.message ?? "Confira os filtros.");
            return;
          }
          setErroFiltro("");
          setFiltro(resultado.data);
        }}
      >
        <label className="grid gap-1 text-sm">
          Cliente ou número
          <Input
            maxLength={100}
            value={rascunhoFiltro.busca}
            onChange={(e) => setRascunhoFiltro({ ...rascunhoFiltro, busca: e.target.value })}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Status
          <select
            className="h-10 rounded-md border bg-background px-3"
            value={rascunhoFiltro.status ?? ""}
            onChange={(e) =>
              setRascunhoFiltro({
                ...rascunhoFiltro,
                status: e.target.value ? (e.target.value as keyof typeof STATUS) : null,
              })
            }
          >
            <option value="">Todos</option>
            {Object.entries(STATUS).map(([valor, rotulo]) => (
              <option key={valor} value={valor}>
                {rotulo}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Criados de
          <Input
            type="date"
            value={rascunhoFiltro.inicio ?? ""}
            onChange={(e) =>
              setRascunhoFiltro({ ...rascunhoFiltro, inicio: e.target.value || null })
            }
          />
        </label>
        <label className="grid gap-1 text-sm">
          Criados até
          <Input
            type="date"
            value={rascunhoFiltro.fim ?? ""}
            onChange={(e) => setRascunhoFiltro({ ...rascunhoFiltro, fim: e.target.value || null })}
          />
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit">Aplicar filtros</Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setFiltro(filtroInicial);
              setRascunhoFiltro(filtroInicial);
              setErroFiltro("");
            }}
          >
            Limpar filtros
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={contexto.isFetching || pedidos.isFetching}
            onClick={() => void (contexto.isError ? contexto.refetch() : pedidos.refetch())}
          >
            Atualizar pedidos
          </Button>
        </div>
        {erroFiltro && (
          <p role="alert" className="text-sm text-destructive sm:col-span-2 lg:col-span-4">
            {erroFiltro}
          </p>
        )}
      </form>

      <section aria-labelledby="mimo-pedidos-recentes" className="mt-6">
        <TituloLista
          ref={tituloLista}
          tabIndex={-1}
          id="mimo-pedidos-recentes"
          className="mb-3 text-lg font-semibold"
        >
          Pedidos encontrados
        </TituloLista>
        {pedidos.isFetching && !pedidos.isPending && (
          <p role="status" className="mb-3 text-sm text-muted-foreground">
            Atualizando pedidos…
          </p>
        )}
        {contexto.isError ? (
          <div role="alert" className="text-sm">
            Não foi possível carregar o painel.{" "}
            <Button variant="link" onClick={() => void contexto.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : pedidos.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            Carregando pedidos…
          </p>
        ) : pedidos.isError ? (
          <div role="alert" className="text-sm">
            Não foi possível carregar os pedidos.{" "}
            <Button variant="link" onClick={() => void pedidos.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : !pedidos.data.disponivel ? (
          <p role="status" className="text-sm text-muted-foreground">
            A listagem de pedidos está indisponível no momento.
          </p>
        ) : pedidos.data.itens.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum pedido encontrado.</p>
        ) : (
          <Table aria-labelledby="mimo-pedidos-recentes">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Número</TableHead>
                <TableHead scope="col">Cliente</TableHead>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col" className="text-right">
                  Total
                </TableHead>
                <TableHead scope="col">Criado em</TableHead>
                <TableHead scope="col">Atualizado em</TableHead>
                <TableHead scope="col">Origem do lead</TableHead>
                <TableHead scope="col">Responsável do pedido</TableHead>
                {podeFaturar && (
                  <TableHead scope="col" className="sticky right-0 bg-background">
                    Ação
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {pedidos.data.itens.map((pedido) => (
                <TableRow key={pedido.id}>
                  <TableCell>
                    <Button asChild variant="link" className="h-auto p-0">
                      <Link
                        to="/mimo/tira-pedido"
                        search={{ busca: String(pedido.numero) }}
                        aria-label={`Abrir pedido ${pedido.numero}`}
                      >
                        #{pedido.numero}
                      </Link>
                    </Button>
                  </TableCell>
                  <TableCell className="min-w-32 wrap-anywhere">
                    {pedido.documento.cliente}
                  </TableCell>
                  <TableCell>{STATUS[pedido.status]}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">
                    {dinheiro(pedido.total)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    <time dateTime={pedido.created_at}>
                      {dataAtualizacao.format(new Date(pedido.created_at))}
                    </time>
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    <time dateTime={pedido.updated_at}>
                      {dataAtualizacao.format(new Date(pedido.updated_at))}
                    </time>
                  </TableCell>
                  <TableCell>
                    {ORIGENS[
                      pedidos.data.contextoPedidos?.[pedido.id]?.origemLead as keyof typeof ORIGENS
                    ] ?? "Não informada"}
                  </TableCell>
                  <TableCell>
                    {pedidos.data.contextoPedidos?.[pedido.id]?.responsavelNome ??
                      (responsavelDoPedido(pedido.documento) === tira?.usuarioId
                        ? "Você"
                        : responsavelDoPedido(pedido.documento)
                          ? "Responsável não disponível"
                          : "Sem responsável")}
                  </TableCell>
                  {podeFaturar && (
                    <TableCell className="sticky right-0 bg-background">
                      {pedido.status === "confirmado" && pedido.empresa_id === tira?.empresaId && (
                        <Button
                          variant="outline"
                          aria-haspopup="dialog"
                          onClick={() => setEnvioOmie(pedido)}
                        >
                          Enviar ao Omie
                        </Button>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {pedidos.data?.disponivel && !pedidos.isError && (
          <nav
            aria-label="Paginação dos pedidos"
            className="mt-4 flex flex-wrap items-center gap-3"
          >
            <Button
              variant="outline"
              disabled={pedidos.isFetching || filtro.pagina <= 1}
              onClick={() => setFiltro({ ...filtro, pagina: filtro.pagina - 1 })}
            >
              Anterior
            </Button>
            <span className="text-sm">
              Página {Math.min(filtro.pagina, paginas)} de {paginas} · {pedidos.data.total} pedidos
            </span>
            <Button
              variant="outline"
              disabled={pedidos.isFetching || filtro.pagina >= paginas}
              onClick={() => setFiltro({ ...filtro, pagina: filtro.pagina + 1 })}
            >
              Próxima
            </Button>
          </nav>
        )}
      </section>
      <Dialog
        open={envioOmie !== null}
        onOpenChange={(aberto) => {
          if (!aberto) setEnvioOmie(null);
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Enviar pedido #{envioOmie?.numero} ao Omie</DialogTitle>
            <DialogDescription>
              Confira os produtos e acompanhe o envio e a autorização da NF-e.
            </DialogDescription>
          </DialogHeader>
          {envioOmie && (
            <MimoOmieOperacaoPedido
              key={envioOmie.id}
              pedido={envioOmie}
              data={dataFaturamento.format(new Date())}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
