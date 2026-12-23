import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ClipboardList,
  FileSpreadsheet,
  Package,
  Paperclip,
  ReceiptText,
  Send,
} from "lucide-react";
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
import { MIGRACAO_COMPROVANTE_PENDENTE } from "@/lib/mimo-comprovante-pix";
import { listarComprovantesPedidosMimo } from "@/lib/mimo-comprovante-pix.functions";
import { ComprovantesPix } from "@/components/mimo-pedido-comprovante-pix";
import { gerarExcelPedido } from "@/lib/mimo-pedido-excel";
import { SeloFrete, SeloPagamento } from "@/components/mimo-pedido-situacao";
import {
  ABAS_PEDIDOS,
  hojeSaoPaulo,
  situacaoPagamento,
  type AbaPedidos,
} from "@/lib/mimo-pedidos-pagamento-frete";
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
  porPagina: 20,
  ordem: "atualizado_desc",
  incluirContexto: true,
  aba: "todos",
});
const dataAtualizacao = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
const dataFaturamento = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });

const rotuloComprovantes = (n: number | null) =>
  n === null
    ? "Comprovantes"
    : n === 0
      ? "Sem comprovante"
      : n === 1
        ? "1 comprovante"
        : `${n} comprovantes`;

async function baixarExcel(pedido: PedidoSalvo) {
  try {
    const url = URL.createObjectURL(await gerarExcelPedido(pedido));
    const a = document.createElement("a");
    a.href = url;
    a.download = `pedido-mimo-${pedido.numero}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (falha) {
    toast.error(falha instanceof Error ? falha.message : "Não foi possível exportar o pedido.");
  }
}

function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-medium text-muted-foreground">{rotulo}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function SeloStatus({
  pedido,
  noOmie,
}: {
  pedido: PedidoSalvo;
  noOmie: ReturnType<typeof usePedidosNoOmie>;
}) {
  const omie = pedido.status === "confirmado" ? noOmie?.[pedido.numero] : undefined;
  return omie && !omie.cancelado ? (
    <MimoSelo tom="ativo" className="whitespace-nowrap">
      No Omie · nº {omie.numeroOmie}
    </MimoSelo>
  ) : (
    <MimoSelo tom={TOM_STATUS[pedido.status]} className="whitespace-nowrap">
      {STATUS[pedido.status]}
    </MimoSelo>
  );
}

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
  const pedidos = useInfiniteQuery({
    queryKey: ["mimo-painel-pedidos", tira?.empresaId, tira?.usuarioId, tira?.papel, filtro],
    queryFn: ({ pageParam }) => listar({ data: { ...filtro, pagina: pageParam } }),
    initialPageParam: 1,
    getNextPageParam: (ultima, _todas, pagina) =>
      pagina < totalPaginas(ultima.total, filtro.porPagina) ? pagina + 1 : undefined,
    enabled: !!tira && !contexto.isError,
    // Trocar de aba mantém a lista na tela até a nova chegar.
    placeholderData: keepPreviousData,
  });
  const partes = pedidos.data?.pages ?? [];
  const ultima = partes.at(-1);
  // Um pedido alterado entre duas cargas muda de posição e pode vir repetido.
  const itens = [
    ...new Map(
      partes.flatMap((parte) => parte.itens).map((pedido) => [pedido.id, pedido]),
    ).values(),
  ];
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const aberto = itens.find((pedido) => pedido.id === abertoId) ?? itens[0];
  const contextoAberto = partes.find((parte) => aberto && parte.contextoPedidos?.[aberto.id])
    ?.contextoPedidos[aberto.id];
  const { fetchNextPage, hasNextPage, isFetching, isFetchNextPageError } = pedidos;
  const fimLista = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Depois de uma falha, só o botão tenta de novo.
    if (!fimLista.current || !hasNextPage || isFetching || isFetchNextPageError) return;
    const observador = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((entrada) => entrada.isIntersecting)) void fetchNextPage();
      },
      { rootMargin: "400px" },
    );
    observador.observe(fimLista.current);
    return () => observador.disconnect();
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError]);
  // Só o pedido aberto mostra comprovantes; a leitura é autorizada no servidor.
  const listarComprovantes = useServerFn(listarComprovantesPedidosMimo);
  const comprovantes = useQuery({
    queryKey: ["mimo-comprovantes-pedidos", tira?.empresaId, tira?.usuarioId, aberto?.id],
    queryFn: () => listarComprovantes({ data: { pedidoIds: [aberto!.id] } }),
    enabled: !!aberto,
  });
  const comprovantesDoPedido = (id: string) =>
    comprovantes.data?.disponivel ? (comprovantes.data.porPedido[id]?.length ?? 0) : null;
  const [anexos, setAnexos] = useState<{ id: string; numero: number } | null>(null);
  const [selecionado, setSelecionado] = useState<PedidoSalvo | null>(null);
  const detalhe = useRef<HTMLElement>(null);
  const [paraOmie, setParaOmie] = useState<PedidoParaOmie | null>(null);
  const [data, setData] = useState("");
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const tituloLista = useRef<HTMLHeadingElement>(null);
  const botaoOrigem = useRef<HTMLButtonElement>(null);
  const TituloLista = integrado ? "h3" : "h2";
  const TituloDetalhe = integrado ? "h4" : "h3";
  const abrirTira = (
    <Button asChild>
      <Link to="/mimo/tira-pedido" search={{}}>
        <ClipboardList aria-hidden="true" /> Abrir Tira-pedido
      </Link>
    </Button>
  );
  const atual = itens.find((pedido) => pedido.id === selecionado?.id);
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
          const resultado = filtroPedidosSchema.safeParse({
            ...rascunhoFiltro,
            aba: filtro.aba,
          });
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
        {!contexto.isError && (
          <div
            role="group"
            aria-label="Filtrar por próximo passo"
            className="mb-3 flex flex-wrap gap-2"
          >
            {(Object.keys(ABAS_PEDIDOS) as AbaPedidos[]).map((aba) => (
              <Button
                key={aba}
                type="button"
                variant={filtro.aba === aba ? "default" : "outline"}
                className="rounded-full"
                aria-pressed={filtro.aba === aba}
                onClick={() => setFiltro({ ...filtro, aba })}
              >
                {ABAS_PEDIDOS[aba]}
                {ultima?.abas && (
                  <span className="tabular-nums opacity-70">{ultima.abas[aba]}</span>
                )}
              </Button>
            ))}
          </div>
        )}
        {isFetching && !pedidos.isPending && !pedidos.isFetchingNextPage && (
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
        ) : pedidos.isError && !isFetchNextPageError ? (
          <div role="alert" className={cn(mimoCartao, "space-y-3 text-sm")}>
            <p className="text-destructive">Não foi possível carregar os pedidos.</p>
            <Button variant="outline" onClick={() => void pedidos.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : !ultima?.disponivel ? (
          <MimoAviso tom="atencao">A listagem de pedidos está indisponível no momento.</MimoAviso>
        ) : itens.length === 0 ? (
          <div className="grid place-items-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
            <div className="max-w-md">
              <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
                <Package aria-hidden="true" className="size-6" />
              </div>
              <p className="text-sm text-muted-foreground">
                {filtro.aba && filtro.aba !== "todos"
                  ? `Nenhum pedido em “${ABAS_PEDIDOS[filtro.aba]}”.`
                  : "Nenhum pedido encontrado."}
              </p>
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
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
              <div>
                <ul aria-labelledby="mimo-pedidos-recentes" className="grid gap-2">
                  {itens.map((pedido) => (
                    <li key={pedido.id}>
                      <button
                        type="button"
                        aria-pressed={pedido.id === aberto?.id}
                        className="grid w-full gap-1.5 rounded-xl border-2 border-border bg-card px-3 py-2.5 text-left text-sm hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-accent/60"
                        onClick={() => {
                          setAbertoId(pedido.id);
                          // No celular o detalhe fica abaixo da lista; no computador já está à vista.
                          detalhe.current?.scrollIntoView({ block: "nearest" });
                        }}
                      >
                        <span className="flex justify-between gap-3 font-medium">
                          <span className="min-w-0 wrap-anywhere">{pedido.documento.cliente}</span>
                          <span className="whitespace-nowrap tabular-nums">
                            {dinheiro(pedido.total)}
                          </span>
                        </span>
                        <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span className="font-semibold text-foreground">#{pedido.numero}</span>
                          <SeloStatus pedido={pedido} noOmie={noOmie} />
                          {situacaoPagamento(pedido, hojeSaoPaulo())?.rotulo}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {/* No celular o detalhe vem depois da lista: carregar sozinho o empurraria, então lá só o botão carrega. */}
                <div ref={fimLista} aria-hidden="true" className="hidden lg:block" />
                {isFetchNextPageError && (
                  <MimoAviso tom="erro" role="alert" className="mt-3">
                    Não foi possível carregar mais pedidos.
                  </MimoAviso>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <span role="status" className="text-sm">
                    {itens.length} de {ultima.total} {ultima.total === 1 ? "pedido" : "pedidos"}
                  </span>
                  {hasNextPage && (
                    <Button
                      variant="outline"
                      disabled={isFetching}
                      onClick={() => void fetchNextPage()}
                    >
                      {pedidos.isFetchingNextPage ? "Carregando…" : "Carregar mais"}
                    </Button>
                  )}
                </div>
              </div>
              {aberto && (
                <section
                  ref={detalhe}
                  aria-labelledby="mimo-pedido-aberto"
                  className={cn(mimoCartao, "grid gap-5 lg:sticky lg:top-4")}
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 space-y-2">
                      <Button asChild variant="link" className="h-auto p-0">
                        <Link
                          to="/mimo/tira-pedido"
                          search={{ busca: String(aberto.numero) }}
                          aria-label={`Abrir pedido ${aberto.numero}`}
                        >
                          Abrir pedido #{aberto.numero}
                        </Link>
                      </Button>
                      <TituloDetalhe id="mimo-pedido-aberto" className="text-xl wrap-anywhere">
                        {aberto.documento.cliente}
                      </TituloDetalhe>
                      <SeloStatus pedido={aberto} noOmie={noOmie} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        aria-label={`Exportar Excel do pedido ${aberto.numero}`}
                        disabled={!aberto.documento.itens.length}
                        onClick={() => void baixarExcel(aberto)}
                      >
                        <FileSpreadsheet aria-hidden="true" /> Exportar Excel
                      </Button>
                      {podeFaturar &&
                        ESTADOS_ENVIO_OMIE.includes(aberto.status) &&
                        aberto.empresa_id === tira?.empresaId && (
                          <>
                            <Button
                              variant="outline"
                              aria-label={`Enviar pedido ${aberto.numero} ao Omie`}
                              aria-haspopup="dialog"
                              onClick={() =>
                                setParaOmie({
                                  id: aberto.id,
                                  versao: aberto.versao,
                                  numero: aberto.numero,
                                })
                              }
                            >
                              <Send aria-hidden="true" /> Enviar ao Omie
                            </Button>
                            {aberto.status === "confirmado" && (
                              <Button
                                aria-label={`Faturar pedido ${aberto.numero}`}
                                aria-haspopup="dialog"
                                onClick={(event) => {
                                  botaoOrigem.current = event.currentTarget;
                                  setData(dataFaturamento.format(new Date()));
                                  setErro("");
                                  setSucesso("");
                                  setSelecionado(aberto);
                                }}
                              >
                                <ReceiptText aria-hidden="true" /> Faturar
                              </Button>
                            )}
                          </>
                        )}
                    </div>
                  </div>
                  <dl className="grid gap-x-6 gap-y-5 border-t border-border pt-5 text-sm sm:grid-cols-2">
                    <Campo rotulo="Total">
                      <span className="text-2xl font-semibold tabular-nums">
                        {dinheiro(aberto.total)}
                      </span>
                    </Campo>
                    <Campo rotulo="Pagamento">
                      <SeloPagamento pedido={aberto} />
                    </Campo>
                    <Campo rotulo="Frete">
                      <SeloFrete pedido={aberto} comprovantes={comprovantesDoPedido(aberto.id)} />
                    </Campo>
                    <Campo rotulo="Comprovante">
                      <Button
                        type="button"
                        variant="link"
                        className="h-auto gap-1 p-0"
                        aria-haspopup="dialog"
                        aria-label={`Comprovantes de pagamento do pedido ${aberto.numero}: ${rotuloComprovantes(comprovantesDoPedido(aberto.id))}`}
                        onClick={() => setAnexos({ id: aberto.id, numero: aberto.numero })}
                      >
                        <Paperclip aria-hidden="true" className="size-3.5" />
                        {rotuloComprovantes(comprovantesDoPedido(aberto.id))}
                      </Button>
                    </Campo>
                    <Campo rotulo="Criado em">
                      <time dateTime={aberto.created_at}>
                        {dataAtualizacao.format(new Date(aberto.created_at))}
                      </time>
                    </Campo>
                    <Campo rotulo="Atualizado em">
                      <time dateTime={aberto.updated_at}>
                        {dataAtualizacao.format(new Date(aberto.updated_at))}
                      </time>
                    </Campo>
                    <Campo rotulo="Origem do lead">
                      {ORIGENS[contextoAberto?.origemLead as keyof typeof ORIGENS] ??
                        "Não informada"}
                    </Campo>
                    <Campo rotulo="Responsável do pedido">
                      {contextoAberto?.responsavelNome ??
                        (responsavelDoPedido(aberto.documento) === tira?.usuarioId
                          ? "Você"
                          : responsavelDoPedido(aberto.documento)
                            ? "Responsável não disponível"
                            : "Sem responsável")}
                    </Campo>
                  </dl>
                </section>
              )}
            </div>
          </>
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
