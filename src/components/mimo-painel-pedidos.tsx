import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ClipboardList, Package, Paperclip, ReceiptText, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import {
  dinheiro,
  responsavelDoPedido,
  STATUS,
  type PedidoSalvo,
  type StatusPedido,
} from "@/lib/mimo-pedido";
import { alterarStatusPedidoMimo, listarPedidosMimo } from "@/lib/mimo-pedido.functions";
import { tiraOptions } from "@/lib/mimo-tira.queries";
import {
  ehGestao,
  erroTransicao,
  filtroPedidosSchema,
  opcoesStatus,
  totalPaginas,
} from "@/lib/mimo-tira-regras";
import { ORIGENS } from "@/lib/mimo-leads";
import { MimoVendasVendedor } from "@/components/mimo-vendas-vendedor";
import { MimoCoberturaPedidos } from "@/components/mimo-cobertura-pedidos";
import { MimoFaturarOmie } from "@/components/mimo-faturar-omie";
import {
  MimoEnviarOmie,
  usePedidosNoOmie,
  type PedidoParaOmie,
} from "@/components/mimo-enviar-omie";
import { PAPEIS_VENDAS_VENDEDOR } from "@/lib/mimo-vendas-vendedor.functions";
import { cn } from "@/lib/utils";
import { ESTADOS_ENVIO_OMIE } from "@/lib/mimo-omie-pedido";
import {
  MAXIMO_PEDIDOS_COMPROVANTES,
  MIGRACAO_COMPROVANTE_PENDENTE,
} from "@/lib/mimo-comprovante-pix";
import { listarComprovantesPedidosMimo } from "@/lib/mimo-comprovante-pix.functions";
import { ComprovantesPix } from "@/components/mimo-pedido-comprovante-pix";
import { SeloFrete, SeloPagamento } from "@/components/mimo-pedido-situacao";
import {
  MimoAviso,
  MimoCabecalho,
  MimoSelo,
  MimoSobDemanda,
  mimoCampo,
  mimoCartao,
  type MimoTom,
} from "@/components/mimo-ui";

const DESCRICAO =
  "Pedidos do Tira-pedido, pela data de criação. Pagamento mostra só os recebimentos confirmados no painel.";
const TOM_STATUS: Record<StatusPedido, MimoTom> = {
  rascunho: "neutro",
  aguardando_pagamento: "atencao",
  confirmado: "atencao",
  faturado: "ativo",
  enviado: "ativo",
  entregue: "ativo",
  cancelado: "erro",
};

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
  const client = useQueryClient();
  const listar = useServerFn(listarPedidosMimo);
  const alterarStatus = useServerFn(alterarStatusPedidoMimo);
  const contexto = useQuery(tiraOptions);
  const tira = contexto.data;
  const podeFaturar =
    !contexto.isError &&
    !!tira?.disponivel &&
    opcoesStatus(tira.papel, "confirmado").includes("faturado");
  const noOmie = usePedidosNoOmie(podeFaturar);
  const pedidos = useQuery({
    queryKey: ["mimo-painel-pedidos", tira?.empresaId, tira?.usuarioId, tira?.papel, filtro],
    queryFn: () => listar({ data: filtro }),
    enabled: !!tira && !contexto.isError,
  });
  // Comprovantes dos pedidos da página numa leitura só, autorizada no servidor.
  const listarComprovantes = useServerFn(listarComprovantesPedidosMimo);
  const idsPagina = (pedidos.data?.itens ?? [])
    .map((pedido) => pedido.id)
    .slice(0, MAXIMO_PEDIDOS_COMPROVANTES);
  const comprovantes = useQuery({
    queryKey: ["mimo-comprovantes-pedidos", tira?.empresaId, tira?.usuarioId, idsPagina],
    queryFn: () => listarComprovantes({ data: { pedidoIds: idsPagina } }),
    enabled: idsPagina.length > 0,
  });
  const comprovantesDoPedido = (id: string) =>
    comprovantes.data?.disponivel ? (comprovantes.data.porPedido[id]?.length ?? 0) : null;
  const [anexos, setAnexos] = useState<{ id: string; numero: number } | null>(null);
  const [selecionado, setSelecionado] = useState<PedidoSalvo | null>(null);
  const [paraOmie, setParaOmie] = useState<PedidoParaOmie | null>(null);
  const paginas = totalPaginas(pedidos.data?.total ?? 0, filtro.porPagina);
  useEffect(() => {
    if (pedidos.data && !pedidos.isError && filtro.pagina > paginas)
      setFiltro((atual) => ({ ...atual, pagina: paginas }));
  }, [pedidos.data, pedidos.isError, filtro.pagina, paginas]);
  const [data, setData] = useState("");
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const tituloLista = useRef<HTMLHeadingElement>(null);
  const botaoOrigem = useRef<HTMLButtonElement>(null);
  const TituloLista = integrado ? "h3" : "h2";
  const abrirTira = (
    <Button asChild>
      <Link to="/mimo/tira-pedido" search={{}}>
        <ClipboardList aria-hidden="true" /> Abrir Tira-pedido
      </Link>
    </Button>
  );
  const atual = pedidos.data?.itens.find((pedido) => pedido.id === selecionado?.id);
  const validacao = !selecionado
    ? null
    : !podeFaturar || !tira || tira.empresaId !== selecionado.empresa_id
      ? "Faturamento indisponível."
      : atual?.versao !== selecionado.versao
        ? "O pedido mudou. Feche e reabra o faturamento."
        : erroTransicao(
            tira.papel,
            selecionado.status,
            "faturado",
            {
              ...selecionado.documento,
              pagamento: { ...selecionado.documento.pagamento, faturadoEm: data },
            },
            selecionado.pix,
          );

  async function faturar() {
    if (!selecionado || validacao || ocupado) return;
    setOcupado(true);
    setErro("");
    try {
      await alterarStatus({
        data: {
          id: selecionado.id,
          versao: selecionado.versao,
          status: "faturado",
          motivo: null,
          faturadoEm: data,
        },
      });
      await Promise.all([
        client.invalidateQueries({ queryKey: ["mimo-painel-pedidos"] }),
        client.invalidateQueries({ queryKey: ["mimo-tira-lista"] }),
      ]);
      setSucesso(`Pedido #${selecionado.numero} faturado.`);
      setSelecionado(null);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Não foi possível faturar o pedido.");
      void pedidos.refetch();
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
      {integrado ? (
        <>
          <header className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-2xl">Painel de pedidos</h2>
            {abrirTira}
          </header>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{DESCRICAO}</p>
        </>
      ) : (
        <MimoCabecalho
          faixa="Pedidos e entregas"
          titulo="Painel de pedidos"
          icon={Package}
          descricao={DESCRICAO}
        >
          {abrirTira}
        </MimoCabecalho>
      )}
      {!!tira && (PAPEIS_VENDAS_VENDEDOR as readonly string[]).includes(tira.papel) && (
        <div className="mt-6 space-y-3">
          <MimoSobDemanda titulo="Cobertura: o que falta faturar">
            <MimoCoberturaPedidos />
          </MimoSobDemanda>
          <MimoSobDemanda titulo="Vendas por vendedor e comissão">
            <MimoVendasVendedor />
          </MimoSobDemanda>
          {podeFaturar && (
            <MimoSobDemanda titulo="Faturar pelas NFs do Omie">
              <MimoFaturarOmie />
            </MimoSobDemanda>
          )}
        </div>
      )}

      <form
        aria-label="Filtros dos pedidos"
        className={cn(mimoCartao, "mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4")}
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
            className={mimoCampo}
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
          <MimoAviso tom="erro" role="alert" className="sm:col-span-2 lg:col-span-4">
            {erroFiltro}
          </MimoAviso>
        )}
      </form>

      <section aria-labelledby="mimo-pedidos-recentes" className="mt-6">
        <TituloLista
          ref={tituloLista}
          tabIndex={-1}
          id="mimo-pedidos-recentes"
          className="mb-3 text-lg"
        >
          Pedidos encontrados
        </TituloLista>
        {pedidos.isFetching && !pedidos.isPending && (
          <p role="status" className="mb-3 text-sm text-muted-foreground">
            Atualizando pedidos…
          </p>
        )}
        {sucesso && (
          <MimoAviso tom="ativo" className="mb-3">
            {sucesso}
          </MimoAviso>
        )}
        {contexto.isError ? (
          <div role="alert" className={cn(mimoCartao, "space-y-3 text-sm")}>
            <p className="text-destructive">Não foi possível carregar o painel.</p>
            <Button variant="outline" onClick={() => void contexto.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : pedidos.isPending ? (
          <div role="status" className="grid gap-3">
            <div
              aria-hidden="true"
              className="h-40 rounded-2xl bg-muted motion-safe:animate-pulse"
            />
            <span className="sr-only">Carregando pedidos…</span>
          </div>
        ) : pedidos.isError ? (
          <div role="alert" className={cn(mimoCartao, "space-y-3 text-sm")}>
            <p className="text-destructive">Não foi possível carregar os pedidos.</p>
            <Button variant="outline" onClick={() => void pedidos.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : !pedidos.data.disponivel ? (
          <MimoAviso tom="atencao">A listagem de pedidos está indisponível no momento.</MimoAviso>
        ) : pedidos.data.itens.length === 0 ? (
          <div className="grid place-items-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
            <div className="max-w-md">
              <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
                <Package aria-hidden="true" className="size-6" />
              </div>
              <p className="text-sm text-muted-foreground">Nenhum pedido encontrado.</p>
            </div>
          </div>
        ) : (
          <>
            {comprovantes.data && !comprovantes.data.disponivel && (
              <MimoAviso tom="atencao" className="mb-3">
                {MIGRACAO_COMPROVANTE_PENDENTE}
              </MimoAviso>
            )}
            {comprovantes.isError && (
              <MimoAviso tom="atencao" className="mb-3">
                Não foi possível contar os comprovantes anexados. Abra “Comprovantes” no pedido para
                conferir.
              </MimoAviso>
            )}
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
              <Table aria-labelledby="mimo-pedidos-recentes">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Número</TableHead>
                    <TableHead scope="col">Cliente</TableHead>
                    <TableHead scope="col">Status e frete</TableHead>
                    <TableHead scope="col">Pagamento</TableHead>
                    <TableHead scope="col" className="text-right">
                      Total
                    </TableHead>
                    <TableHead scope="col">Criado em</TableHead>
                    <TableHead scope="col">Atualizado em</TableHead>
                    <TableHead scope="col">Origem do lead</TableHead>
                    <TableHead scope="col">Responsável do pedido</TableHead>
                    {podeFaturar && (
                      <TableHead scope="col" className="sticky right-0 bg-card">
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
                      <TableCell>
                        {pedido.status === "confirmado" &&
                        noOmie?.[pedido.numero] &&
                        !noOmie[pedido.numero]!.cancelado ? (
                          <MimoSelo tom="ativo" className="whitespace-nowrap">
                            No Omie · nº {noOmie[pedido.numero]!.numeroOmie}
                          </MimoSelo>
                        ) : (
                          <MimoSelo tom={TOM_STATUS[pedido.status]} className="whitespace-nowrap">
                            {STATUS[pedido.status]}
                          </MimoSelo>
                        )}
                        <div className="mt-1 min-w-40">
                          <SeloFrete
                            pedido={pedido}
                            comprovantes={comprovantesDoPedido(pedido.id)}
                          />
                        </div>
                      </TableCell>
                      <TableCell className="min-w-44">
                        <SeloPagamento pedido={pedido} />
                        {(() => {
                          const n = comprovantesDoPedido(pedido.id);
                          const rotulo =
                            n === null
                              ? "Comprovantes"
                              : n === 0
                                ? "Sem comprovante"
                                : n === 1
                                  ? "1 comprovante"
                                  : `${n} comprovantes`;
                          return (
                            <Button
                              type="button"
                              variant="link"
                              className={cn(
                                "mt-1 h-auto gap-1 p-0 text-xs",
                                !n && "text-muted-foreground",
                              )}
                              aria-haspopup="dialog"
                              aria-label={`Comprovantes de pagamento do pedido ${pedido.numero}: ${rotulo}`}
                              onClick={() => setAnexos({ id: pedido.id, numero: pedido.numero })}
                            >
                              <Paperclip aria-hidden="true" className="size-3.5" />
                              {rotulo}
                            </Button>
                          );
                        })()}
                      </TableCell>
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
                          pedidos.data.contextoPedidos?.[pedido.id]
                            ?.origemLead as keyof typeof ORIGENS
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
                        <TableCell className="sticky right-0 bg-card">
                          {ESTADOS_ENVIO_OMIE.includes(pedido.status) &&
                            pedido.empresa_id === tira?.empresaId && (
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  variant="outline"
                                  aria-label={`Enviar pedido ${pedido.numero} ao Omie`}
                                  aria-haspopup="dialog"
                                  onClick={() =>
                                    setParaOmie({
                                      id: pedido.id,
                                      versao: pedido.versao,
                                      numero: pedido.numero,
                                    })
                                  }
                                >
                                  <Send aria-hidden="true" /> Enviar ao Omie
                                </Button>
                                {pedido.status === "confirmado" && (
                                  <Button
                                    aria-label={`Faturar pedido ${pedido.numero}`}
                                    aria-haspopup="dialog"
                                    onClick={(event) => {
                                      botaoOrigem.current = event.currentTarget;
                                      setData(dataFaturamento.format(new Date()));
                                      setErro("");
                                      setSucesso("");
                                      setSelecionado(pedido);
                                    }}
                                  >
                                    <ReceiptText aria-hidden="true" /> Faturar
                                  </Button>
                                )}
                              </div>
                            )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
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
      <MimoEnviarOmie pedido={paraOmie} onFechar={() => setParaOmie(null)} />
      <Dialog open={!!anexos} onOpenChange={(aberto) => !aberto && setAnexos(null)}>
        <DialogContent className="mimo-tira max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Comprovantes de pagamento · Pedido #{anexos?.numero}</DialogTitle>
            <DialogDescription>
              Veja ou anexe o comprovante do cliente. O pagamento só conta como recebido depois de
              confirmado pela gestão no pedido.
            </DialogDescription>
          </DialogHeader>
          {anexos && (
            <ComprovantesPix pedidoId={anexos.id} gestao={!!tira && ehGestao(tira.papel)} />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!selecionado}
        onOpenChange={(aberto) => {
          if (!aberto && !ocupado) setSelecionado(null);
        }}
      >
        <DialogContent
          className="mimo-tira max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (botaoOrigem.current?.isConnected ? botaoOrigem.current : tituloLista.current)?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Faturar pedido #{selecionado?.numero}</DialogTitle>
            <DialogDescription>
              Confirme a data de faturamento. O histórico do pedido será preservado.
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void faturar();
            }}
          >
            <label className="grid gap-2 text-sm">
              Data de faturamento
              <Input
                type="date"
                value={data}
                required
                disabled={ocupado}
                onChange={(event) => {
                  setData(event.target.value);
                  setErro("");
                }}
              />
            </label>
            {(erro || validacao) && (
              <MimoAviso tom="erro" role="alert">
                {erro || validacao}
                {selecionado && podeFaturar && tira?.empresaId === selecionado.empresa_id && (
                  <>
                    {" "}
                    <Link
                      className="font-medium underline"
                      to="/mimo/tira-pedido"
                      search={{ busca: String(selecionado.numero) }}
                      onClick={() => setSelecionado(null)}
                    >
                      Abrir pedido
                    </Link>
                  </>
                )}
              </MimoAviso>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={ocupado}
                onClick={() => setSelecionado(null)}
              >
                Voltar
              </Button>
              <Button type="submit" disabled={!selecionado || !!validacao || ocupado}>
                {ocupado ? "Faturando…" : "Confirmar faturamento"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
