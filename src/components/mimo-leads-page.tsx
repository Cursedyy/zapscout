import { lazy, Suspense, useEffect, useId, useState } from "react";
import { useSearch } from "@tanstack/react-router";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Hourglass,
  Inbox,
  KanbanSquare,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  TrendingDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { contextoMimoOptions } from "@/lib/mimo-contexto";
import { atualizarConsultasMimo } from "@/lib/mimo-cache";
import { abrirLeadComercialMimo } from "@/lib/mimo-comercial.functions";
import { conversaLeadOptions } from "@/lib/mimo-conversa.queries";
import { listarLeadsMimo, type FiltrosMimo } from "@/lib/mimo-leads.functions";
import { filtrosIniciais, leadsMimoOptions } from "@/lib/mimo-leads.queries";
import { ETAPAS, ORIGENS, PERFIS, podeEditarLead, type MimoLead } from "@/lib/mimo-leads";
import { cn } from "@/lib/utils";
import {
  carregarChatAtendimento,
  EspacoConversaMimo,
  ListaAtendimentoMimo,
} from "./mimo-atendimento-lead";
import { MimoCarregando } from "./mimo-carregando";
import { Escolha, MimoLeadEditor } from "./mimo-lead-editor";
import { FollowupsLeadMimo } from "./mimo-lead-followups";
import type { EtapaLead } from "./mimo-lead-painel";
import { MimoLeadsEspera } from "./mimo-leads-espera";
import { MimoPerdasPage } from "./mimo-perdas-page";
import { MimoAviso } from "./mimo-ui";

export { filtrosIniciais, leadsMimoOptions } from "@/lib/mimo-leads.queries";
export { contextoMimoOptions } from "@/lib/mimo-contexto";

const PedidoLead = lazy(() =>
  import("./mimo-pedido-lead-dialogo").then((m) => ({ default: m.PedidoLeadDialogo })),
);
const visoes = [
  { id: "entrada", nome: "Caixa de entrada", Icone: Inbox },
  { id: "funil", nome: "Funil comercial", Icone: KanbanSquare },
  { id: "retornos", nome: "Fila de retornos", Icone: CalendarClock },
  { id: "perdas", nome: "Motivos de perda", Icone: TrendingDown },
] as const;
type Visao = (typeof visoes)[number]["id"];
const itensPorPagina = 30;

export function MimoLeadsPage() {
  const { data: contexto } = useSuspenseQuery(contextoMimoOptions);
  const client = useQueryClient();
  const [visao, setVisao] = useState<Visao>("entrada");
  const [filtros, setFiltros] = useState(filtrosIniciais);
  const [busca, setBusca] = useState("");
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const filtrosId = useId();
  const parametroLead = useSearch({ from: "/_authenticated/mimo/leads" }).lead;
  const [selecionado, setSelecionado] = useState(parametroLead);
  const [editor, setEditor] = useState<{
    lead: MimoLead | null;
    aba?: "cadastro" | "contexto" | "followups";
    etapa?: EtapaLead;
  } | null>(null);
  // O lead do clique, e não o selecionado: salvar o pedido pode tirar o lead da lista filtrada.
  const [pedidoLead, setPedidoLead] = useState<MimoLead | null>(null);
  const membros = Object.fromEntries(contexto.membros.map((m) => [m.user_id, m.nome]));
  const membrosComerciais = Object.fromEntries(
    contexto.membros
      .filter((m) => ["administrador", "gestor", "vendedor"].includes(m.papel))
      .map((m) => [m.user_id, m.nome]),
  );
  const listar = useServerFn(listarLeadsMimo);
  const abrir = useServerFn(abrirLeadComercialMimo);
  const lista = useQuery({
    ...leadsMimoOptions(contexto.usuarioId, filtros),
    queryFn: ({ signal }) => listar({ data: filtros, signal }),
    placeholderData: keepPreviousData,
    enabled: visao === "entrada" || visao === "funil",
  });
  const leadNaPagina = lista.data?.leads.find((lead) => lead.id === selecionado);
  const detalhe = useQuery({
    queryKey: ["mimo-lead-atendimento", contexto.usuarioId, selecionado],
    queryFn: ({ signal }) => abrir({ data: { id: selecionado! }, signal }),
    enabled: !!selecionado && (!leadNaPagina || visao === "retornos"),
    staleTime: 15_000,
    retry: false,
  });
  const lead =
    visao === "retornos"
      ? (detalhe.data ?? (detalhe.isError ? undefined : leadNaPagina))
      : (leadNaPagina ?? detalhe.data);
  const total = lista.data?.total ?? 0;
  // Só a Caixa de entrada ocupa a tela toda no computador; as outras visões rolam com a página.
  const entrada = visao === "entrada";
  const temFiltros =
    filtros.inicio ||
    filtros.fim ||
    filtros.origem ||
    filtros.perfil ||
    filtros.etapa ||
    filtros.responsavel ||
    filtros.semProposta ||
    filtros.busca ||
    busca;
  // Só o que fica dentro do painel: a busca e "Qualificados sem proposta" já aparecem na tela.
  const temFiltroNoPainel =
    filtros.inicio ||
    filtros.fim ||
    filtros.origem ||
    filtros.perfil ||
    filtros.etapa ||
    filtros.responsavel;

  useEffect(() => {
    if (parametroLead) setSelecionado(parametroLead);
  }, [parametroLead]);

  function prepararConversa(id: string) {
    void carregarChatAtendimento().catch(() => {});
    void client.prefetchQuery(conversaLeadOptions(contexto.usuarioId, id, 0, contexto.empresaId));
  }

  function selecionar(id: string) {
    prepararConversa(id);
    setSelecionado(id);
  }

  function selecionarVisao(nova: Visao) {
    if (nova === visao) return;
    setVisao(nova);
    if (!window.matchMedia("(min-width: 1024px)").matches) setSelecionado(undefined);
  }

  function filtrar<K extends keyof FiltrosMimo>(campo: K, valor: FiltrosMimo[K]) {
    setFiltros((f) => ({ ...f, [campo]: valor, pagina: 0 }));
  }

  const dataFiltro = (v: string | null) => (v ? new Date(v).toLocaleDateString("sv-SE") : "");
  return (
    <section
      className={cn("min-w-0", entrada && "lg:flex lg:h-dvh lg:flex-col lg:overflow-hidden")}
    >
      {/* O espaço à direita é do Mimus, que começa no canto de cima. */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-3 py-2 sm:px-5 md:pr-20">
        <h1 className="text-xl font-semibold">Leads</h1>
        <div
          role="group"
          aria-label="Visualização de leads"
          className="flex flex-wrap gap-1.5 max-lg:order-1 max-lg:basis-full lg:mr-auto"
        >
          {visoes.map(({ id, nome, Icone }) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant="outline"
              className={cn(
                "lg:max-xl:[&_svg]:hidden",
                visao === id && "border-primary/60 bg-accent text-accent-foreground",
              )}
              aria-pressed={visao === id}
              onClick={() => selecionarVisao(id)}
            >
              <Icone aria-hidden="true" /> {nome}
            </Button>
          ))}
        </div>
        <MimoLeadsEspera compacto />
        <Button
          size="sm"
          className="max-lg:ml-auto max-md:mr-10"
          onClick={() => setEditor({ lead: null })}
        >
          <Plus aria-hidden="true" /> Novo lead
        </Button>
      </header>

      {visao === "perdas" && (
        <div className="px-3 pb-5 sm:px-5 xl:px-7">
          <MimoPerdasPage embutido />
        </div>
      )}
      <div
        hidden={visao === "perdas"}
        className={cn(
          "min-w-0 items-start overflow-hidden border-border bg-card",
          visao !== "perdas" && "grid",
          entrada
            ? "max-lg:mx-3 max-lg:my-4 max-lg:rounded-2xl max-lg:border max-lg:shadow-[var(--shadow-card)] max-lg:sm:mx-5 lg:min-h-0 lg:flex-1 lg:grid-cols-[clamp(15rem,27%,22rem)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:items-stretch"
            : "mx-3 my-4 rounded-2xl border shadow-[var(--shadow-card)] sm:mx-5 xl:mx-7",
          visao === "retornos" && "lg:grid-cols-[minmax(15rem,0.92fr)_minmax(0,2fr)]",
        )}
      >
        <div
          className={cn(
            "min-w-0 bg-background/70 lg:self-stretch",
            visao === "funil" ? "border-b" : "lg:border-r",
            entrada && "lg:flex lg:min-h-0 lg:flex-col",
            selecionado && "max-lg:hidden",
          )}
        >
          {visao === "retornos" ? (
            <FollowupsLeadMimo
              usuarioId={contexto.usuarioId}
              membros={membrosComerciais}
              fila={{ leads: lista.data?.leads ?? [], selecionado, preparar: prepararConversa }}
              onOpen={selecionar}
            />
          ) : (
            <>
              <div className="shrink-0 space-y-2 p-3 pb-0">
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    filtrar("busca", busca);
                  }}
                >
                  <Input
                    aria-label="Pesquisar leads"
                    placeholder="Empresa, contato ou telefone"
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    maxLength={200}
                    className="min-w-0"
                  />
                  <Button variant="outline" size="icon" type="submit" aria-label="Pesquisar">
                    <Search aria-hidden="true" />
                  </Button>
                </form>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-pressed={filtros.semProposta}
                    title="Leads que o agente passou à equipe e ainda não têm pedido no Tira-pedido, do mais antigo para o mais novo."
                    className={cn(
                      "flex-1 justify-start",
                      filtros.semProposta && "border-primary/60 bg-accent text-accent-foreground",
                    )}
                    onClick={() => filtrar("semProposta", !filtros.semProposta)}
                  >
                    <Hourglass aria-hidden="true" /> Qualificados sem proposta
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="relative"
                    aria-expanded={filtrosAbertos}
                    aria-controls={filtrosId}
                    onClick={() => setFiltrosAbertos((abertos) => !abertos)}
                  >
                    <SlidersHorizontal aria-hidden="true" />
                    Filtros
                    {temFiltroNoPainel && (
                      <>
                        <span className="sr-only"> · ativos</span>
                        <span
                          aria-hidden="true"
                          className="absolute right-0 top-0 size-2 rounded-full bg-primary ring-2 ring-background"
                        />
                      </>
                    )}
                  </Button>
                  {filtrosAbertos && (
                    <div
                      id={filtrosId}
                      className={cn(
                        "@container grid basis-full gap-2.5 rounded-xl border border-border bg-card p-2.5 text-sm",
                        entrada && "lg:max-h-[45dvh] lg:overflow-y-auto",
                        visao === "funil" ? "sm:grid-cols-3 xl:grid-cols-6" : "grid-cols-2",
                      )}
                    >
                      <Escolha
                        label="Etapa"
                        value={filtros.etapa}
                        opcoes={{ "": "Todas", ...ETAPAS }}
                        onChange={(v) => filtrar("etapa", v)}
                      />
                      <Escolha
                        label="Responsável"
                        value={filtros.responsavel}
                        opcoes={{ "": "Todos", sem: "Sem responsável", ...membros }}
                        onChange={(v) => filtrar("responsavel", v as FiltrosMimo["responsavel"])}
                      />
                      <Escolha
                        label="Origem"
                        value={filtros.origem}
                        opcoes={{ "": "Todas", ...ORIGENS }}
                        onChange={(v) => filtrar("origem", v)}
                      />
                      <Escolha
                        label="Perfil"
                        value={filtros.perfil}
                        opcoes={{ "": "Todos", ...PERFIS }}
                        onChange={(v) => filtrar("perfil", v)}
                      />
                      {/* Painel estreito: uma data por linha, senão o ícone do calendário fica cortado. */}
                      <label className="grid min-w-0 gap-1.5 @max-[18.5rem]:col-span-full">
                        Entrada de
                        <Input
                          type="date"
                          className="min-w-0"
                          value={dataFiltro(filtros.inicio)}
                          onChange={(e) =>
                            filtrar(
                              "inicio",
                              e.target.value
                                ? new Date(`${e.target.value}T00:00:00`).toISOString()
                                : null,
                            )
                          }
                        />
                      </label>
                      <label className="grid min-w-0 gap-1.5 @max-[18.5rem]:col-span-full">
                        Entrada até
                        <Input
                          type="date"
                          className="min-w-0"
                          value={dataFiltro(filtros.fim)}
                          onChange={(e) =>
                            filtrar(
                              "fim",
                              e.target.value
                                ? new Date(`${e.target.value}T23:59:59.999`).toISOString()
                                : null,
                            )
                          }
                        />
                      </label>
                      {temFiltros && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="col-span-full w-fit"
                          onClick={() => {
                            setFiltros(filtrosIniciais);
                            setBusca("");
                          }}
                        >
                          Limpar filtros
                        </Button>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-base text-muted-foreground">
                    <h2 className="font-semibold">
                      {visao === "funil" ? "Etapas comerciais" : "Conversas"}
                    </h2>
                    {lista.data && (
                      <p className="text-sm">
                        {total} {total === 1 ? "lead" : "leads"}
                        {visao === "funil" && total > itensPorPagina && " · quadro por página"}
                      </p>
                    )}
                    {lista.isPlaceholderData && (
                      <span role="status" className="text-sm">
                        Atualizando leads…
                      </span>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Atualizar leads"
                    disabled={lista.isFetching}
                    onClick={() => void lista.refetch()}
                  >
                    <RefreshCw aria-hidden="true" />
                  </Button>
                </div>
              </div>
              {lista.isPending ? (
                <MimoCarregando />
              ) : lista.isError ? (
                <MimoAviso tom="erro" role="alert" className="mx-3 mb-4">
                  Não foi possível carregar os leads.{" "}
                  <Button variant="link" onClick={() => void lista.refetch()}>
                    Tentar novamente
                  </Button>
                </MimoAviso>
              ) : (
                <div
                  aria-busy={lista.isPlaceholderData}
                  className={cn(entrada && "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col")}
                >
                  <ListaAtendimentoMimo
                    leads={lista.data.leads}
                    membros={membros}
                    funil={visao === "funil"}
                    selecionado={selecionado}
                    onSelect={selecionar}
                    onPrepare={prepararConversa}
                  />
                </div>
              )}
              {(total > itensPorPagina || filtros.pagina > 0) && (
                <nav
                  aria-label="Páginas de leads"
                  className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-2"
                >
                  <span className="text-sm text-muted-foreground">
                    Página {filtros.pagina + 1} de {Math.max(1, Math.ceil(total / itensPorPagina))}
                  </span>
                  <div className="flex gap-1">
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label="Página anterior"
                      disabled={!filtros.pagina || lista.isFetching}
                      onClick={() => setFiltros((f) => ({ ...f, pagina: f.pagina - 1 }))}
                    >
                      <ChevronLeft aria-hidden="true" />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label="Próxima página"
                      disabled={lista.isFetching || (filtros.pagina + 1) * itensPorPagina >= total}
                      onClick={() => setFiltros((f) => ({ ...f, pagina: f.pagina + 1 }))}
                    >
                      <ChevronRight aria-hidden="true" />
                    </Button>
                  </div>
                </nav>
              )}
            </>
          )}
        </div>
        <div className={cn("@container min-w-0", !selecionado && "max-lg:hidden")}>
          {selecionado && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="m-2 lg:hidden"
              onClick={() => setSelecionado(undefined)}
            >
              <ArrowLeft aria-hidden="true" /> Voltar para a lista
            </Button>
          )}
          <EspacoConversaMimo
            lead={lead}
            usuarioId={contexto.usuarioId}
            papel={contexto.papel}
            membros={membros}
            alturaTotal={entrada}
            carregando={!!selecionado && detalhe.isPending}
            erro={detalhe.isError}
            onRetry={() => void detalhe.refetch()}
            onCadastro={(atual, etapa) =>
              // A leitura do lead demora: não troca um cadastro que a pessoa abriu nesse meio tempo.
              setEditor((aberto) => aberto ?? { lead: atual, aba: "cadastro", etapa })
            }
            onMontarPedido={setPedidoLead}
            onFicha={() => lead && setEditor({ lead, aba: "contexto" })}
            onFollowups={() => lead && setEditor({ lead, aba: "followups" })}
          />
        </div>
      </div>
      {editor && (
        <MimoLeadEditor
          key={editor.lead?.id ?? "novo"}
          lead={editor.lead}
          abaInicial={editor.aba}
          etapaInicial={editor.etapa}
          usuarioId={contexto.usuarioId}
          vendedor={contexto.papel === "vendedor"}
          podeEditar={
            !editor.lead ||
            podeEditarLead(contexto.papel, contexto.usuarioId, editor.lead.responsavel_id)
          }
          membros={membros}
          membrosComerciais={membrosComerciais}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            void atualizarConsultasMimo(client);
          }}
        />
      )}
      {pedidoLead && (
        <Suspense fallback={null}>
          <PedidoLead
            lead={pedidoLead}
            usuarioId={contexto.usuarioId}
            onClose={() => setPedidoLead(null)}
          />
        </Suspense>
      )}
    </section>
  );
}
