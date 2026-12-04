// Página pública: o próprio lead monta o pedido pelo link.
// Celular: uma coluna, kits rolando para o lado e barra do pedido presa no rodapé.
// Computador (lg): produtos em grade à esquerda e o resumo "Seu pedido" fixo à direita.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, Loader2, Minus, PackageCheck, Plus, ShoppingBag } from "lucide-react";
import { Route } from "@/routes/mimo.pedido-publico";
import { carregarLinkPedidoMimo, enviarLinkPedidoMimo } from "@/lib/mimo-pedido-publico.functions";
import {
  agruparPorCategoria,
  limitarQtd,
  limparQuantidades,
  quantidadesDoKit,
  quantidadesParaEnvio,
  reais,
  resumoPedido,
  type ItemCatalogoLink,
  type Quantidades,
} from "@/lib/mimo-pedido-publico";
import { FONTE_MARCA_URL, TEMA_MIMO } from "@/lib/mimo-tema";
import { cn } from "@/lib/utils";

// O estilo global da barra de rolagem não tem camada e vence classes do Tailwind; inline vence.
const SEM_BARRA = { scrollbarWidth: "none" } as const;
const chaveRascunho = (token: string) => `mimo-link-pedido:${token.slice(0, 24)}`;
const idCategoria = (c: string) =>
  `cat-${c
    .normalize("NFD")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .toLowerCase()}`;

const LARGURA = {
  estreita: "max-w-lg",
  revisao: "max-w-lg md:max-w-2xl",
  catalogo: "max-w-lg md:max-w-3xl lg:max-w-6xl",
};
function Moldura({
  children,
  largura = "estreita",
}: {
  children: React.ReactNode;
  largura?: keyof typeof LARGURA;
}) {
  return (
    // Mesma identidade do painel e dos formulários públicos (mimo-app + tema da marca).
    <div data-theme={TEMA_MIMO} className="mimo-app min-h-dvh bg-background text-foreground">
      <link rel="stylesheet" href={FONTE_MARCA_URL} />
      <div className={cn("mx-auto w-full", LARGURA[largura])}>{children}</div>
    </div>
  );
}

function Logo() {
  return <img src="/mimo/logo-marca.png" alt="MiMo Esse Pode" className="h-10 w-auto" />;
}

function Aviso({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <Moldura>
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <Logo />
        <h1 className="text-2xl font-bold">{titulo}</h1>
        <p className="text-base text-muted-foreground">{texto}</p>
      </main>
    </Moldura>
  );
}

function Contador({
  produto,
  quantidade,
  mudar,
}: {
  produto: ItemCatalogoLink;
  quantidade: number;
  mudar: (n: number) => void;
}) {
  if (quantidade === 0)
    return (
      <button
        type="button"
        onClick={() => mudar(1)}
        aria-label={`Adicionar ${produto.nome}`}
        className="flex h-11 shrink-0 items-center gap-1 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 active:scale-95"
      >
        <Plus className="size-4" aria-hidden="true" /> Adicionar
      </button>
    );
  return (
    <div className="flex h-11 shrink-0 items-center rounded-full border-2 border-primary bg-background">
      <button
        type="button"
        onClick={() => mudar(quantidade - 1)}
        aria-label={`Tirar um de ${produto.nome}`}
        className="flex size-10 items-center justify-center rounded-full text-primary hover:bg-primary/10 active:bg-primary/10"
      >
        <Minus className="size-5" aria-hidden="true" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={1000}
        aria-label={`Quantidade de ${produto.nome}`}
        value={quantidade}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => mudar(limitarQtd(Number(e.target.value)))}
        className="w-10 bg-transparent text-center text-base font-bold [appearance:textfield] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button
        type="button"
        onClick={() => mudar(quantidade + 1)}
        aria-label={`Colocar mais um de ${produto.nome}`}
        className="flex size-10 items-center justify-center rounded-full text-primary hover:bg-primary/10 active:bg-primary/10"
      >
        <Plus className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}

export function PedidoPublicoMimo() {
  const { token } = Route.useSearch();
  const carregar = useServerFn(carregarLinkPedidoMimo);
  const enviar = useServerFn(enviarLinkPedidoMimo);
  const q = useQuery({
    queryKey: ["mimo-link-pedido", token],
    queryFn: () => carregar({ data: { token } }),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [qtd, setQtd] = useState<Quantidades>({});
  const [restaurado, setRestaurado] = useState(false);
  const [etapa, setEtapa] = useState<"escolher" | "revisar">("escolher");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [concluido, setConcluido] = useState<{ numero: number | null; total: number } | null>(null);
  const catalogo = q.data?.catalogo;

  // Rascunho no próprio celular: se a página recarregar, o lead não perde o que escolheu.
  useEffect(() => {
    if (!catalogo || restaurado) return;
    try {
      setQtd(
        limparQuantidades(JSON.parse(localStorage.getItem(chaveRascunho(token)) ?? "{}"), catalogo),
      );
    } catch {
      /* sem rascunho */
    }
    setRestaurado(true);
  }, [catalogo, restaurado, token]);
  useEffect(() => {
    if (!restaurado || concluido) return;
    try {
      localStorage.setItem(chaveRascunho(token), JSON.stringify(quantidadesParaEnvio(qtd)));
    } catch {
      /* armazenamento indisponível */
    }
  }, [qtd, restaurado, concluido, token]);

  useEffect(() => {
    const el = document.documentElement;
    el.classList.add("mimo-app");
    if (TEMA_MIMO) el.dataset.theme = TEMA_MIMO;
    return () => {
      el.classList.remove("mimo-app");
      if (TEMA_MIMO) delete el.dataset.theme;
    };
  }, []);

  const grupos = useMemo(() => agruparPorCategoria(catalogo ?? []), [catalogo]);
  const resumo = useMemo(() => resumoPedido(catalogo ?? [], qtd), [catalogo, qtd]);

  if (q.isPending)
    return (
      <Moldura>
        <main
          className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6"
          role="status"
        >
          <Logo />
          <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
          <p className="text-base text-muted-foreground">Carregando o catálogo…</p>
        </main>
      </Moldura>
    );
  if (q.isError)
    return (
      <Aviso
        titulo="Este link não está mais ativo"
        texto="Ele pode ter expirado ou já ter sido usado. Peça um novo link para quem te atendeu no WhatsApp."
      />
    );
  if (concluido)
    return (
      <Moldura>
        <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
          <div className="flex size-16 items-center justify-center rounded-full bg-success/15 text-success">
            <Check className="size-9" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold">Pedido recebido!</h1>
          {concluido.numero !== null && (
            <p className="text-base">
              Número do pedido: <strong>{concluido.numero}</strong>
            </p>
          )}
          <p className="text-base">
            Total dos produtos: <strong>{reais(concluido.total)}</strong>
          </p>
          <p className="text-base text-muted-foreground">
            Nossa equipe vai te chamar no WhatsApp para confirmar entrega e pagamento.
          </p>
        </main>
      </Moldura>
    );

  const { kits, minimo, leadNome } = q.data;
  const mudar = (codigo: string, n: number) =>
    setQtd((atual) => {
      const novo = { ...atual };
      const v = limitarQtd(n);
      if (v > 0) novo[codigo] = v;
      else delete novo[codigo];
      return novo;
    });
  const usarKit = (kitId: string) => {
    const kit = kits.find((k) => k.id === kitId);
    if (kit) setQtd(quantidadesDoKit(kit, q.data.catalogo));
  };
  const confirmar = async () => {
    if (enviando) return;
    setEnviando(true);
    setErro("");
    try {
      const r = await enviar({ data: { token, quantidades: quantidadesParaEnvio(qtd) } });
      try {
        localStorage.removeItem(chaveRascunho(token));
      } catch {
        /* nada */
      }
      setConcluido({ numero: r.numero, total: resumo.total });
      window.scrollTo({ top: 0 });
    } catch (e) {
      setErro(
        e instanceof Error && e.message
          ? e.message
          : "Não foi possível enviar o pedido. Tente de novo.",
      );
    } finally {
      setEnviando(false);
    }
  };
  const primeiroNome = leadNome.trim().split(/\s+/)[0] ?? "";

  if (etapa === "revisar")
    return (
      <Moldura largura="revisao">
        <main className="px-4 pb-40 pt-4 lg:px-8 lg:pb-16 lg:pt-10">
          <button
            type="button"
            onClick={() => setEtapa("escolher")}
            className="-ml-2 flex h-11 items-center gap-1 rounded-full px-2 text-base font-medium text-primary hover:bg-primary/10"
          >
            <ArrowLeft className="size-5" aria-hidden="true" /> Voltar e editar
          </button>
          <h1 className="mt-2 text-2xl font-bold lg:text-3xl">Confira seu pedido</h1>
          <ul className="mt-4 divide-y rounded-2xl border bg-card">
            {resumo.itens.map((p) => (
              <li key={p.codigo} className="flex items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="font-semibold leading-snug">{p.nome}</p>
                  <p className="text-sm text-muted-foreground">
                    {p.quantidade} × {reais(p.preco)}
                    {p.unidade ? ` · ${p.unidade}` : ""}
                  </p>
                </div>
                <p className="shrink-0 font-semibold">{reais(p.subtotal)}</p>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-center justify-between rounded-2xl bg-primary/10 p-4 text-lg">
            <span className="font-medium">Total dos produtos</span>
            <strong>{reais(resumo.total)}</strong>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Depois de enviar, nossa equipe te chama no WhatsApp para confirmar entrega e pagamento.
          </p>
          {erro && (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-base text-destructive"
            >
              {erro}
            </p>
          )}
          {/* Celular: botão preso no rodapé. Computador: logo abaixo do total, à direita. */}
          <div className="fixed inset-x-0 bottom-0 border-t bg-background/95 backdrop-blur lg:static lg:mt-6 lg:flex lg:justify-end lg:border-0 lg:bg-transparent lg:backdrop-blur-none">
            <div className="mx-auto w-full max-w-lg px-4 md:max-w-2xl pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 lg:mx-0 lg:w-80 lg:max-w-none lg:p-0">
              <button
                type="button"
                onClick={() => void confirmar()}
                disabled={enviando}
                className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-lg font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
              >
                {enviando ? (
                  <>
                    <Loader2 className="size-5 animate-spin" aria-hidden="true" /> Enviando…
                  </>
                ) : (
                  <>
                    <PackageCheck className="size-5" aria-hidden="true" /> Enviar pedido
                  </>
                )}
              </button>
            </div>
          </div>
        </main>
      </Moldura>
    );

  const textoMinimo =
    resumo.unidades === 0
      ? `Pedido mínimo: ${reais(minimo)}`
      : resumo.atingiuMinimo
        ? "Pedido mínimo atingido ✓"
        : `Faltam ${reais(resumo.falta)} para o mínimo`;

  return (
    <Moldura largura="catalogo">
      <header className="px-4 pt-5 lg:px-8 lg:pt-8">
        <Logo />
        <h1 className="mt-4 text-2xl font-bold leading-tight lg:text-3xl">
          {primeiroNome ? `Olá, ${primeiroNome}! ` : ""}Monte seu pedido
        </h1>
        <p className="mt-1 text-base text-muted-foreground">
          <span className="lg:hidden">Toque</span>
          <span className="hidden lg:inline">Clique</span> em{" "}
          <strong className="text-foreground">Adicionar</strong> nos produtos que quiser. Pedido
          mínimo de {reais(minimo)}.
        </p>
      </header>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-8 lg:px-8">
        <div className="min-w-0">
          {kits.length > 0 && (
            <section className="mt-5 lg:mt-6" aria-labelledby="kits-titulo">
              <h2 id="kits-titulo" className="px-4 text-lg font-bold lg:px-0">
                Com pressa? Comece com um kit
              </h2>
              <div
                className="mt-2 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 lg:grid lg:grid-cols-3 lg:overflow-visible lg:px-0 xl:grid-cols-4 [&::-webkit-scrollbar]:hidden"
                style={SEM_BARRA}
              >
                {kits.map((k) => {
                  const total = resumoPedido(
                    q.data.catalogo,
                    quantidadesDoKit(k, q.data.catalogo),
                  ).total;
                  return (
                    <button
                      key={k.id}
                      type="button"
                      onClick={() => usarKit(k.id)}
                      className="w-44 shrink-0 snap-start rounded-2xl border-2 border-primary/30 bg-card p-3 text-left transition-colors hover:border-primary active:scale-[0.98] lg:w-auto"
                    >
                      <span className="block font-bold">{k.nome}</span>
                      <span className="block text-sm text-muted-foreground">
                        {k.itens.length} produtos
                      </span>
                      <span className="mt-1 block font-semibold">{reais(total)}</span>
                      <span className="mt-2 block text-sm font-semibold text-primary">
                        Usar este kit
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="px-4 text-sm text-muted-foreground lg:px-0">
                Depois você ajusta as quantidades como quiser.
              </p>
            </section>
          )}

          {grupos.length > 1 && (
            <nav
              aria-label="Categorias"
              className="sticky top-0 z-10 mt-4 border-b bg-background/95 backdrop-blur"
            >
              <div
                className="flex gap-2 overflow-x-auto px-4 py-2 lg:flex-wrap lg:px-0 [&::-webkit-scrollbar]:hidden"
                style={SEM_BARRA}
              >
                {grupos.map((g) => (
                  <button
                    key={g.categoria}
                    type="button"
                    onClick={() =>
                      document
                        .getElementById(idCategoria(g.categoria))
                        ?.scrollIntoView({ behavior: "smooth", block: "start" })
                    }
                    className="h-9 shrink-0 rounded-full border bg-card px-4 text-sm font-medium transition-colors hover:border-primary hover:text-primary"
                  >
                    {g.categoria}
                  </button>
                ))}
              </div>
            </nav>
          )}

          <main className="px-4 pb-44 lg:px-0 lg:pb-16">
            {grupos.map((g) => (
              <section
                key={g.categoria}
                id={idCategoria(g.categoria)}
                className="scroll-mt-16 pt-5"
              >
                <h2 className="text-lg font-bold">{g.categoria}</h2>
                <ul className="mt-2 space-y-2 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
                  {g.itens.map((p) => {
                    const n = qtd[p.codigo] ?? 0;
                    return (
                      <li
                        key={p.codigo}
                        className={cn(
                          "flex items-center justify-between gap-3 rounded-2xl border bg-card p-3",
                          n > 0 && "border-primary bg-primary/5",
                        )}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold leading-snug">{p.nome}</p>
                          <p className="text-sm text-muted-foreground">
                            {reais(p.preco)}
                            {p.unidade ? ` · ${p.unidade}` : ""}
                          </p>
                          {n > 0 && (
                            <p className="text-sm font-semibold text-primary">
                              {reais(n * p.preco)}
                            </p>
                          )}
                        </div>
                        <Contador produto={p} quantidade={n} mudar={(v) => mudar(p.codigo, v)} />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </main>
        </div>

        {/* Um único resumo: barra presa no rodapé do celular, painel fixo à direita no computador. */}
        <aside
          aria-label="Seu pedido"
          className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur lg:sticky lg:inset-auto lg:top-6 lg:mt-6 lg:rounded-2xl lg:border lg:bg-card lg:shadow-sm lg:backdrop-blur-none"
        >
          <div className="mx-auto w-full max-w-lg px-4 md:max-w-3xl pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 lg:max-w-none lg:p-5">
            <div className="hidden lg:block">
              <h2 className="text-lg font-bold">Seu pedido</h2>
              {resumo.itens.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  Nenhum produto ainda. Escolha à esquerda ou comece com um kit.
                </p>
              ) : (
                <ul className="mt-3 max-h-[45vh] divide-y overflow-y-auto pr-1">
                  {resumo.itens.map((p) => (
                    <li
                      key={p.codigo}
                      className="flex items-start justify-between gap-3 py-2 text-sm"
                    >
                      <span className="min-w-0">
                        <span className="block font-medium leading-snug">{p.nome}</span>
                        <span className="text-muted-foreground">
                          {p.quantidade} × {reais(p.preco)}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold">{reais(p.subtotal)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 flex items-center justify-between border-t pt-3">
                <span className="font-medium">Total dos produtos</span>
                <strong className="text-lg">{reais(resumo.total)}</strong>
              </div>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-muted lg:mt-4"
              role="progressbar"
              aria-label="Progresso até o pedido mínimo"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(resumo.progresso * 100)}
            >
              <div
                className={cn(
                  "h-full rounded-full transition-all",
                  resumo.atingiuMinimo ? "bg-success" : "bg-primary",
                )}
                style={{ width: `${resumo.progresso * 100}%` }}
              />
            </div>
            <p className="mt-1.5 text-sm" aria-live="polite">
              {textoMinimo}
            </p>
            <button
              type="button"
              disabled={resumo.itens.length === 0}
              onClick={() => {
                setErro("");
                setEtapa("revisar");
                window.scrollTo({ top: 0 });
              }}
              className="mt-2 flex h-14 w-full items-center justify-between gap-3 rounded-2xl bg-primary px-5 text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground lg:mt-3"
            >
              <span className="flex items-center gap-2 text-base font-bold">
                <ShoppingBag className="size-5" aria-hidden="true" />
                {resumo.atingiuMinimo
                  ? "Revisar pedido"
                  : `${resumo.unidades} ${resumo.unidades === 1 ? "item" : "itens"}`}
              </span>
              <span className="text-lg font-bold">{reais(resumo.total)}</span>
            </button>
          </div>
        </aside>
      </div>
    </Moldura>
  );
}
