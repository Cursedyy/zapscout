import { temRascunhoPedido } from "@/lib/mimo-rascunho";
import { atualizarConsultasMimo } from "@/lib/mimo-cache";
import { useMimoDebounce } from "@/lib/use-mimo-debounce";
import { abrirLeadComercialMimo } from "@/lib/mimo-comercial.functions";
import { useServerFn } from "@tanstack/react-start";
import { filtroPedidosSchema, totalPaginas, type FiltroPedidos } from "@/lib/mimo-tira-regras";
import { useState } from "react";
import {
  useSuspenseQuery,
  useQueryClient,
  useQuery,
  keepPreviousData,
} from "@tanstack/react-query";
import { tiraOptions } from "@/lib/mimo-tira.queries";
import { Plus, Search, ClipboardList, Package, Gift, Wallet, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Escolha } from "@/components/mimo-lead-editor";
import { EditorPedido } from "@/components/mimo-pedido-editor";
import { ConfigTira } from "@/components/mimo-tira-config";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoAviso, MimoCabecalho } from "@/components/mimo-ui";
import { carregarTiraMimo, listarPedidosMimo } from "@/lib/mimo-pedido.functions";
import { criarLinkPedidoMimo } from "@/lib/mimo-pedido-publico.functions";
import { dinheiro, indicadoresPedidos, STATUS, type PedidoSalvo } from "@/lib/mimo-pedido";
export { tiraOptions } from "@/lib/mimo-tira.queries";

export function MimoTiraPage({ search = {} }: { search?: { lead?: string; busca?: string } } = {}) {
  const { data: c } = useSuspenseQuery(tiraOptions);
  const client = useQueryClient();
  const obterLead = useServerFn(abrirLeadComercialMimo);
  const leadInicial = useQuery({
    queryKey: ["mimo-tira-lead-inicial", c.usuarioId, search.lead],
    queryFn: () => obterLead({ data: { id: search.lead! } }),
    enabled: !!search.lead,
  });
  const [salvo, setSalvo] = useState<{ id: string; novo: boolean } | null>(null);
  const [editor, setEditor] = useState<{ pedido: PedidoSalvo | null } | null>(() =>
    search.lead ? { pedido: null } : null,
  );
  const [busca, setBusca] = useState(search.busca ?? "");
  const [status, setStatus] = useState("");
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [pagina, setPagina] = useState(1);
  const [ordem, setOrdem] = useState<FiltroPedidos["ordem"]>("atualizado_desc");
  const [porPagina, setPorPagina] = useState(25);
  const listar = useServerFn(listarPedidosMimo);
  const criarLink = useServerFn(criarLinkPedidoMimo);
  const buscaDebounced = useMimoDebounce(busca);
  const filtro = filtroPedidosSchema.parse({
    busca: buscaDebounced,
    status: status || null,
    inicio: inicio || null,
    fim: fim || null,
    pagina,
    porPagina,
    ordem,
  });
  const q = useQuery({
    queryKey: ["mimo-tira-lista", filtro],
    queryFn: () => listar({ data: filtro }),
    enabled: c.disponivel,
    placeholderData: keepPreviousData,
  });
  const refresh = () => {
    void atualizarConsultasMimo(client);
  };
  const pedidos = q.data?.itens ?? [];
  const r = indicadoresPedidos(pedidos);
  const paginas = totalPaginas(q.data?.total ?? 0, porPagina);
  return (
    <section className="mimo-tira min-h-dvh bg-background px-4 py-6 text-foreground md:px-8 md:py-8">
      <div className="mx-auto max-w-7xl">
        {editor && search.lead && leadInicial.isPending ? (
          <MimoCarregando />
        ) : editor && leadInicial.isError ? (
          <MimoAviso tom="erro" role="alert">
            Não foi possível abrir o cliente autorizado.
          </MimoAviso>
        ) : editor ? (
          <EditorPedido
            key={editor.pedido?.id ?? "novo"}
            contexto={
              leadInicial.data
                ? {
                    ...c,
                    leads: [
                      leadInicial.data,
                      ...c.leads.filter((l) => l.id !== leadInicial.data.id),
                    ],
                  }
                : c
            }
            leadInicial={leadInicial.data}
            atual={editor.pedido}
            onClose={() => setEditor(null)}
            onSaved={(r) => {
              setEditor(null);
              setSalvo(r ?? null);
              refresh();
            }}
            refresh={refresh}
          />
        ) : (
          <>
            <MimoCabecalho
              faixa="Pedidos e entregas"
              titulo="Tira-pedido MiMo"
              icon={ClipboardList}
            >
              <Button
                variant="outline"
                size="icon"
                aria-label="Atualizar pedidos"
                onClick={refresh}
              >
                <RefreshCw aria-hidden="true" />
              </Button>
              <Button onClick={() => setEditor({ pedido: null })}>
                <Plus aria-hidden="true" />
                {temRascunhoPedido({
                  empresaId: c.empresaId,
                  usuarioId: c.usuarioId,
                  papel: c.papel,
                  pedidoRef: null,
                })
                  ? "Continuar rascunho"
                  : "Novo pedido"}
              </Button>
              {search.lead && <Button variant="outline" onClick={async () => { const r = await criarLink({ data: { leadId: search.lead! } }); await navigator.clipboard.writeText(`${window.location.origin}/mimo/pedido-publico?token=${r.token}`); setSalvo({ id: '', novo: false }); }}>Gerar link de pedido</Button>}
            </MimoCabecalho>
            {!c.disponivel && (
              <MimoAviso tom="atencao" className="mt-6">
                <strong>Gravação aguardando liberação segura.</strong> Catálogo e montagem
                disponíveis para revisão. Nenhum pedido será gravado antes da confirmação do backup.
              </MimoAviso>
            )}
            {salvo && (
              <div
                role="status"
                className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm"
              >
                <p>
                  <strong>Pedido salvo.</strong> Para enviar à fila de faturamento, abra o pedido e
                  use <strong>Confirmado</strong> nas ações de status.
                </p>
                <div className="flex flex-wrap gap-2">
                  {pedidos.find((x) => x.id === salvo.id) && (
                    <Button
                      size="sm"
                      onClick={() => {
                        const x = pedidos.find((x) => x.id === salvo.id);
                        if (x) {
                          setSalvo(null);
                          setEditor({ pedido: x });
                        }
                      }}
                    >
                      Abrir para confirmar
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setSalvo(null)}>
                    Fechar
                  </Button>
                </div>
              </div>
            )}
            <Tabs defaultValue="pedidos" className="mt-6">
              <TabsList className="h-auto max-w-full justify-start overflow-x-auto">
                <TabsTrigger value="pedidos">Pedidos</TabsTrigger>
                <TabsTrigger value="catalogo">Catálogo</TabsTrigger>
                <TabsTrigger value="brindes">Brindes</TabsTrigger>
                <TabsTrigger value="modelos">Modelos de PDV</TabsTrigger>
                <TabsTrigger value="comercial">Comercial</TabsTrigger>
                <TabsTrigger value="logistica">Logística</TabsTrigger>
              </TabsList>
              <TabsContent value="pedidos" className="space-y-6 pt-4">
                <div className="grid grid-cols-2 gap-x-4 gap-y-6 border-y border-border py-5 lg:grid-cols-3 xl:grid-cols-6">
                  {[
                    { label: "Confirmados", valor: String(r.confirmados), icon: ClipboardList },
                    { label: "Faturados", valor: String(r.faturados), icon: Package },
                    { label: "Receita cobrada", valor: dinheiro(r.receitaCobrada), icon: Wallet },
                    { label: "Recebimentos", valor: dinheiro(r.recebidos), icon: Wallet },
                    { label: "Fretes", valor: dinheiro(r.fretes), icon: Package },
                    { label: "Bonificações", valor: dinheiro(r.bonificacoes), icon: Gift },
                  ].map(({ label, valor, icon: Icon }) => (
                    <div key={label}>
                      <p className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Icon className="h-4 w-4" />
                        {label}
                      </p>
                      <strong className="mt-2 block text-xl">{valor}</strong>
                    </div>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="grid gap-1 text-xs">
                    Pesquisar pedido
                    <div className="relative">
                      <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                      <Input
                        className="pl-9"
                        aria-label="Pesquisar pedido"
                        maxLength={100}
                        placeholder="Número ou cliente"
                        value={busca}
                        onChange={(e) => {
                          setBusca(e.target.value.slice(0, 100));
                          setPagina(1);
                        }}
                      />
                    </div>
                  </label>
                  <Escolha
                    label="Filtrar status"
                    value={status}
                    opcoes={{ "": "Todos", ...STATUS }}
                    onChange={(v) => {
                      setStatus(v);
                      setPagina(1);
                    }}
                  />
                  <label className="grid gap-1 text-xs">
                    Criado de
                    <Input
                      aria-label="Pedidos criados de"
                      type="date"
                      value={inicio}
                      onChange={(e) => {
                        setInicio(e.target.value);
                        setPagina(1);
                      }}
                    />
                  </label>
                  <label className="grid gap-1 text-xs">
                    Criado até
                    <Input
                      aria-label="Pedidos criados até"
                      type="date"
                      value={fim}
                      onChange={(e) => {
                        setFim(e.target.value);
                        setPagina(1);
                      }}
                    />
                  </label>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Escolha
                    label="Ordenar pedidos"
                    value={ordem}
                    opcoes={{
                      atualizado_desc: "Atualizados: mais recentes",
                      atualizado_asc: "Atualizados: mais antigos",
                      numero_desc: "Número: decrescente",
                      numero_asc: "Número: crescente",
                      total_desc: "Total: maior primeiro",
                      total_asc: "Total: menor primeiro",
                    }}
                    onChange={(v) => {
                      setOrdem(v as FiltroPedidos["ordem"]);
                      setPagina(1);
                    }}
                  />
                  <Escolha
                    label="Pedidos por página"
                    value={String(porPagina)}
                    opcoes={{ 10: "10", 25: "25", 50: "50", 100: "100" }}
                    onChange={(v) => {
                      setPorPagina(Number(v));
                      setPagina(1);
                    }}
                  />
                </div>
                {q.isFetching && (
                  <p role="status" className="text-sm text-muted-foreground">
                    Carregando pedidos…
                  </p>
                )}
                {q.error && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                  >
                    <p>Não foi possível carregar os pedidos.</p>
                    <Button variant="outline" size="sm" onClick={() => void q.refetch()}>
                      Tentar novamente
                    </Button>
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-xs text-muted-foreground">
                      <tr>
                        <th className="py-3">Pedido / cliente</th>
                        <th>Status</th>
                        <th>Versão</th>
                        <th>Total</th>
                        <th>Atualizado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pedidos.map((p) => (
                        <tr key={p.id} className="border-b border-border">
                          <td className="py-3">
                            <Button
                              variant="link"
                              className="h-auto whitespace-normal p-0 text-left"
                              onClick={() => setEditor({ pedido: p })}
                            >
                              #{p.numero} · {p.documento.cliente}
                            </Button>
                          </td>
                          <td className="px-2">{STATUS[p.status]}</td>
                          <td>{p.versao}</td>
                          <td className="whitespace-nowrap">{dinheiro(p.total)}</td>
                          <td className="whitespace-nowrap pl-3">
                            {new Date(p.updated_at).toLocaleDateString("pt-BR")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!pedidos.length && (
                    <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
                      <div className="grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
                        <ClipboardList aria-hidden="true" className="size-6" />
                      </div>
                      <h2 className="text-lg">Nenhum pedido encontrado</h2>
                      <Button variant="outline" onClick={() => setEditor({ pedido: null })}>
                        <Plus aria-hidden="true" />
                        Montar pedido
                      </Button>
                    </div>
                  )}
                </div>
                <nav
                  aria-label="Paginação dos pedidos"
                  className="flex flex-wrap items-center justify-between gap-3"
                >
                  <p className="text-xs text-muted-foreground">
                    Página {pagina} de {paginas} · {q.data?.total ?? 0} pedidos · Indicadores dos
                    pedidos nesta página
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      disabled={!c.disponivel || pagina <= 1 || q.isFetching}
                      onClick={() => setPagina((p) => p - 1)}
                    >
                      Anterior
                    </Button>
                    <Button
                      variant="outline"
                      disabled={!c.disponivel || pagina >= paginas || q.isFetching}
                      onClick={() => setPagina((p) => p + 1)}
                    >
                      Próxima
                    </Button>
                  </div>
                </nav>
              </TabsContent>
              {(["catalogo", "brindes", "modelos", "comercial", "logistica"] as const).map(
                (area) => (
                  <TabsContent key={area} value={area} className="pt-5">
                    <ConfigTira
                      key={`${area}-${c.configVersao}`}
                      contexto={c}
                      area={area}
                      refresh={refresh}
                    />
                  </TabsContent>
                ),
              )}
            </Tabs>
          </>
        )}
      </div>
    </section>
  );
}
