import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useState } from "react";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoTelaCarregando } from "@/components/mimo-tela-carregando";
import { NotificationBell } from "@/components/notification-bell";
import { DicaMenu } from "@/components/mimo-dica-menu";
import { MimoFeedbackButton } from "@/components/mimo-feedback-button";
import { MimusChat } from "@/components/mimus-chat";
import { MimoLeadsEspera } from "@/components/mimo-leads-espera";
import { useIsMobile } from "@/hooks/use-mobile";
import { useMimoPreload } from "@/lib/use-mimo-preload";
import { limparRascunhosMemoria } from "@/lib/mimo-rascunho-memoria";
import {
  BarChart3,
  ShoppingCart,
  Globe2,
  Calculator,
  ChevronDown,
  KanbanSquare,
  Users,
  Instagram,
  ImageUp,
  Handshake,
  LayoutDashboard,
  Loader2,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Workflow,
  ShieldAlert,
  ShieldCheck,
  Upload,
  ClipboardList,
  MessageCircle,
  Network,
  BrainCircuit,
  BriefcaseBusiness,
  Megaphone,
  MessageSquare,
  Truck,
  Store,
  Package,
  PackagePlus,
  BookOpen,
  Receipt,
  Headset,
  Settings2,
  BadgePercent,
  Wallet,
  ScrollText,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { obterAcessoMimo } from "@/lib/mimo.functions";
import { PAGINAS_POR_PAPEL, podeAbrirPagina, type AcessoMimo } from "@/lib/mimo-acesso";
import { CANAIS_DASHBOARD, CANAIS_SEM_INTEGRACAO } from "@/lib/mimo-dashboard-canais";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MimoFeedbackNavIndicator } from "@/components/mimo-feedback-nav-indicator";
import { FONTE_MARCA_URL, MIMO_TEMA_MARCA, TEMA_MIMO } from "@/lib/mimo-tema";

export const Route = createFileRoute("/_authenticated/mimo")({
  // Roda a cada troca de menu. Mesma chave do menu do ZapScout; mudança de cargo aparece em até 5 min ou no F5.
  beforeLoad: async ({ context }) => ({
    mimoAcesso: await context.queryClient.fetchQuery({
      queryKey: ["mimo-acesso", context.usuarioId],
      queryFn: () => obterAcessoMimo(),
      staleTime: 5 * 60_000,
      retry: false,
    }),
  }),
  head: () => ({
    meta: [{ name: "robots", content: "noindex, nofollow" }],
    links: MIMO_TEMA_MARCA ? [{ rel: "stylesheet", href: FONTE_MARCA_URL }] : [],
  }),
  pendingComponent: () => <Carregando texto="Verificando seu acesso…" />,
  errorComponent: () => <AcessoNegado />,
  notFoundComponent: () => <AcessoNegado />,
  component: MimoLayout,
});

/** `tambem`: páginas sem item próprio no menu que marcam este como o atual. */
type LinkMenu = { to: string; label: string; icon: LucideIcon; tambem?: readonly string[] };
type GrupoMenu = { grupo: string; icon: LucideIcon; itens: LinkMenu[] };

/** Pages grouped by sector so the sidebar stays short. Access is still decided per
 * page by podeAbrirPagina; a group shows only the pages the role can open, and a
 * group left with a single page renders that page as a plain link. */
const nav: (LinkMenu | GrupoMenu)[] = [
  {
    grupo: "Dashboard",
    icon: LayoutDashboard,
    itens: [
      { to: "/mimo", label: "Tele-venda", icon: Headset },
      {
        to: "/mimo/trafego-pago",
        label: "Tráfego pago",
        icon: Megaphone,
        tambem: ["/mimo/relatorios"],
      },
      { to: "/mimo/canal-distribuidor-regional", label: "Distribuidor Regional", icon: Store },
      { to: "/mimo/canal-site", label: "Site", icon: ShoppingCart },
      // Canal sem integração não tem número: fica só na barra de canais até ser conectado.
      {
        to: "/mimo/vendas-por-canal",
        label: "Vendas por canal",
        icon: BarChart3,
        tambem: CANAIS_DASHBOARD.filter((c) => CANAIS_SEM_INTEGRACAO.includes(c.id)).map(
          (c) => c.to,
        ),
      },
      { to: "/mimo/dre", label: "DRE", icon: Calculator },
    ],
  },
  {
    grupo: "Comercial",
    icon: Store,
    itens: [
      { to: "/mimo/leads", label: "Leads", icon: KanbanSquare, tambem: ["/mimo/perdas"] },
      { to: "/mimo/carteira", label: "Carteira", icon: BriefcaseBusiness },
      { to: "/mimo/arvore-comercial", label: "Árvore Comercial", icon: Network },
      { to: "/mimo/condicoes-comerciais", label: "Condições comerciais", icon: ScrollText },
      {
        to: "/mimo/representantes-comerciais",
        label: "Representantes comerciais",
        icon: BadgePercent,
      },
      { to: "/mimo/representantes", label: "Candidatos a representante", icon: Handshake },
    ],
  },
  {
    grupo: "Pedidos e entregas",
    icon: Package,
    itens: [
      { to: "/mimo/tira-pedido", label: "Tira-pedido", icon: ClipboardList },
      { to: "/mimo/produtos", label: "Produtos", icon: PackagePlus },
      { to: "/mimo/pedidos", label: "Pedidos", icon: Package },
      { to: "/mimo/rastreamento", label: "Rastreamento", icon: Truck },
      { to: "/mimo/omie", label: "OMIE · CFOP", icon: Receipt },
    ],
  },
  {
    grupo: "Marketing",
    icon: Megaphone,
    itens: [
      { to: "/mimo/campanhas", label: "Campanhas", icon: Megaphone },
      { to: "/mimo/criativos", label: "Gerador de criativos", icon: WandSparkles },
      { to: "/mimo/campanha-desenhos", label: "Campanha de desenhos", icon: ImageUp },
      { to: "/mimo/catalogo", label: "Catálogo do agente", icon: BookOpen },
      { to: "/mimo/influenciadores", label: "Influenciadores MiMo", icon: Instagram },
      { to: "/mimo/meta-ads", label: "Meta Ads", icon: Upload },
      { to: "/mimo/automacoes", label: "Automações", icon: Workflow },
    ],
  },
  {
    grupo: "Atendimento",
    icon: Headset,
    itens: [
      { to: "/mimo/whatsapp", label: "WhatsApp", icon: MessageCircle },
      { to: "/mimo/agente", label: "Agente de atendimento", icon: MessageCircle },
      { to: "/mimo/mapa-cerebro", label: "Mapa do cérebro", icon: BrainCircuit },
    ],
  },
  {
    grupo: "Gestão",
    icon: Settings2,
    itens: [
      { to: "/mimo/mercado", label: "Inteligência de mercado", icon: Globe2 },
      { to: "/mimo/relatorios-omie", label: "Relatórios Omie", icon: Receipt },
      { to: "/mimo/inadimplencia", label: "Inadimplência", icon: Wallet },
      { to: "/mimo/analise-credito", label: "Análise de crédito", icon: ShieldCheck },
      { to: "/mimo/equipe", label: "Equipe", icon: Users },
      { to: "/mimo/feedbacks", label: "Feedbacks", icon: MessageSquare },
    ],
  },
];

/** Escolha de menu recolhido (true) ou aberto (false): Leads tem a dela, as outras páginas dividem outra. */
const CHAVE_MENU = "mimo:menu-recolhido";
/** Item só com o ícone; o aviso de novidade vai para o canto, sem tirar o ícone do centro. */
const ITEM_RECOLHIDO =
  "relative md:h-11 md:justify-center md:px-0 md:[&>[role=status]]:absolute md:[&>[role=status]]:right-1.5 md:[&>[role=status]]:top-1.5";

const idGrupo = (grupo: string) =>
  `mimo-grupo-${grupo
    .normalize("NFD")
    .replace(/[^\w]+/g, "-")
    .toLowerCase()}`;

function Carregando({ texto }: { texto: string }) {
  if (MIMO_TEMA_MARCA) return <MimoTelaCarregando texto={texto} />;
  return (
    <div
      data-theme={TEMA_MIMO}
      className="mimo-app grid min-h-dvh place-items-center bg-background"
    >
      <div className="flex flex-col items-center gap-3 text-muted-foreground">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
        <p className="text-sm">{texto}</p>
      </div>
    </div>
  );
}

function AcessoNegado() {
  return (
    <main
      data-theme={TEMA_MIMO}
      className="mimo-app grid min-h-dvh place-items-center bg-background p-6"
    >
      <div className="max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
        <ShieldAlert className="mx-auto h-10 w-10 text-destructive" />
        <h1 className="mt-4 text-2xl font-semibold">Acesso negado</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Sua conta não tem permissão para acessar esta área.
        </p>
        <Button asChild className="mt-6">
          <Link to="/app">Voltar ao início</Link>
        </Button>
      </div>
    </main>
  );
}

function MimoLayout() {
  const { mimoAcesso }: { mimoAcesso: AcessoMimo } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [grupoAbertoManual, setGrupoAbertoManual] = useState<{
    caminho: string;
    grupo: string | null;
  } | null>(null);
  const [menuRecolhido, setMenuRecolhido] = useState({ leads: true, demais: false });
  const [vagaMenu, setVagaMenu] = useState<HTMLElement | null>(null);
  const [vagaCelular, setVagaCelular] = useState<HTMLElement | null>(null);
  const [dispensados, setDispensados] = useState<string[]>([]);
  const celular = useIsMobile();
  const preload = useMimoPreload(
    mimoAcesso.autorizado ? PAGINAS_POR_PAPEL[mimoAcesso.papel] : [],
    pathname.replace(/\/+$/, "") || "/mimo",
  );
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const navegando = useRouterState({ select: (s) => s.isLoading });
  const sair = async () => {
    preload.cancelar();
    limparRascunhosMemoria();
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/login", replace: true });
  };
  useEffect(() => {
    const el = document.documentElement;
    el.classList.add("mimo-app");
    if (TEMA_MIMO) el.dataset.theme = TEMA_MIMO;
    return () => {
      el.classList.remove("mimo-app");
      if (TEMA_MIMO) delete el.dataset.theme;
    };
  }, []);
  useEffect(() => {
    try {
      const salvo = JSON.parse(localStorage.getItem(CHAVE_MENU) ?? "null");
      if (salvo) setMenuRecolhido({ leads: salvo.leads !== false, demais: salvo.demais === true });
    } catch {
      // Sem armazenamento, vale o padrão de cada página.
    }
  }, []);
  const caminho = pathname.replace(/\/+$/, "") || "/mimo";
  useEffect(() => setGrupoAbertoManual(null), [caminho]);
  const emLeads = caminho === "/mimo/leads";
  const pagina = emLeads ? "leads" : "demais";
  // No menu recolhido, abrir um grupo expande o menu só até trocar de página.
  const recolhido = !celular && menuRecolhido[pagina] && grupoAbertoManual?.caminho !== caminho;
  function alternarMenu() {
    const novo = { ...menuRecolhido, [pagina]: !recolhido };
    setGrupoAbertoManual(null);
    setMenuRecolhido(novo);
    try {
      localStorage.setItem(CHAVE_MENU, JSON.stringify(novo));
    } catch {
      // Sem armazenamento, a escolha vale até recarregar.
    }
  }
  const permitido = !mimoAcesso.autorizado || podeAbrirPagina(mimoAcesso.papel, caminho);
  useEffect(() => {
    if (mimoAcesso.autorizado && !permitido)
      navigate({ to: PAGINAS_POR_PAPEL[mimoAcesso.papel][0] as "/mimo", replace: true });
  }, [mimoAcesso, permitido, navigate]);
  if (!mimoAcesso.autorizado) return <AcessoNegado />;
  const { nome, papel, empresa, cargo } = mimoAcesso;
  const veFeedbacks = papel === "administrador" || papel === "gestor";
  const ehAtivo = (to: string) =>
    caminho === to || (to !== "/mimo" && caminho.startsWith(`${to}/`));
  const paginaAtual = ({ to, tambem }: LinkMenu) => ehAtivo(to) || !!tambem?.some(ehAtivo);
  const menu = nav.flatMap((item): (LinkMenu | GrupoMenu)[] => {
    if (!("grupo" in item)) return podeAbrirPagina(papel, item.to) ? [item] : [];
    const itens = item.itens.filter((i) => podeAbrirPagina(papel, i.to));
    if (itens.length === 0) return [];
    // Quem só abre a página inicial vê o dashboard completo, não a divisão por área.
    if (itens.length === 1)
      return itens[0].to === "/mimo"
        ? [{ ...itens[0], label: item.grupo, icon: item.icon }]
        : itens;
    return [{ ...item, itens }];
  });
  const grupoAberto =
    grupoAbertoManual?.caminho === caminho
      ? grupoAbertoManual.grupo
      : (menu.find((item): item is GrupoMenu => "grupo" in item && item.itens.some(paginaAtual))
          ?.grupo ?? null);

  function renderLink(item: LinkMenu, filho = false) {
    const { to, label, icon: Icon } = item;
    const ativo = paginaAtual(item);
    // Subitem fica escondido no menu recolhido: a dica dele ficaria presa no canto (0,0).
    return (
      <DicaMenu key={to} texto={recolhido && !filho && label}>
        <Link
          to={to}
          preload={false}
          onPointerEnter={() => preload(to)}
          onFocus={() => preload(to)}
          onTouchStart={() => preload(to)}
          data-ativo={ativo || undefined}
          className={cn(
            "flex shrink-0 items-center gap-3 rounded-lg text-sm transition-colors",
            filho ? "px-2 py-2" : "px-3 py-2.5",
            recolhido && ITEM_RECOLHIDO,
            ativo
              ? "bg-primary/15 font-medium text-sidebar-accent-foreground"
              : "text-sidebar-foreground/80 hover:bg-sidebar-accent/50",
          )}
        >
          <Icon
            aria-hidden="true"
            className={cn(
              "size-[18px] shrink-0",
              ativo ? "text-primary-glow" : "text-sidebar-foreground/55",
            )}
          />
          <span className={cn(recolhido && "md:sr-only")}>{label}</span>
          {to === "/mimo/feedbacks" && veFeedbacks && <MimoFeedbackNavIndicator />}
        </Link>
      </DicaMenu>
    );
  }

  return (
    <div
      data-theme={TEMA_MIMO}
      className="mimo-app flex min-h-dvh flex-col bg-background md:flex-row"
    >
      <aside
        className={cn(
          "border-b border-sidebar-border bg-sidebar md:sticky md:top-0 md:flex md:h-dvh md:shrink-0 md:flex-col md:border-b-0 md:border-r",
          recolhido ? "md:w-16" : "md:w-64",
        )}
      >
        <div
          data-mimo-toolbar
          className={cn("border-b border-sidebar-border px-5 py-4", recolhido && "md:px-2 md:py-3")}
        >
          <div
            className={cn("flex items-center justify-between gap-2", recolhido && "md:flex-col")}
          >
            {MIMO_TEMA_MARCA ? (
              <img
                src="/mimo/logo-marca.png"
                alt="MiMo. Esse Pode!"
                width={172}
                height={147}
                className={cn("h-16 w-auto", recolhido && "md:h-9")}
              />
            ) : (
              <p className="font-display text-2xl leading-none tracking-tight text-secondary-foreground">
                MiMo<span className="text-primary">.</span>
              </p>
            )}
            <div className={cn("flex items-center gap-1", recolhido && "md:flex-col")}>
              {["administrador", "gestor", "administrativo"].includes(papel) && (
                <NotificationBell />
              )}
              <DicaMenu texto={recolhido && "Expandir menu"}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="max-md:hidden"
                  aria-expanded={!recolhido}
                  aria-controls="mimo-navegacao"
                  aria-label={recolhido ? "Expandir menu" : "Recolher menu"}
                  onClick={alternarMenu}
                >
                  {recolhido ? (
                    <PanelLeftOpen aria-hidden="true" />
                  ) : (
                    <PanelLeftClose aria-hidden="true" />
                  )}
                </Button>
              </DicaMenu>
            </div>
          </div>
          {!MIMO_TEMA_MARCA && !recolhido && (
            <p className="mt-1 font-display text-sm italic leading-tight text-primary">
              Esse Pode!
            </p>
          )}
          <p className={cn("mt-2 text-xs text-muted-foreground", recolhido && "md:hidden")}>
            {empresa} · Ambiente comercial
          </p>
        </div>
        <nav
          id="mimo-navegacao"
          data-mimo-toolbar
          aria-label="Navegação MiMo"
          className="flex items-start gap-1 overflow-x-auto px-3 py-3 md:flex-1 md:flex-col md:items-stretch"
        >
          {menu.map((item) => {
            if (!("grupo" in item)) return renderLink(item);
            const { grupo, icon: Icon, itens } = item;
            const contemAtivo = itens.some(paginaAtual);
            const aberto = !recolhido && grupoAberto === grupo;
            const destacado = recolhido && contemAtivo;
            const id = idGrupo(grupo);
            return (
              <div key={grupo} className="shrink-0">
                <DicaMenu texto={recolhido && grupo}>
                  <button
                    type="button"
                    data-ativo={destacado || undefined}
                    aria-current={destacado || undefined}
                    aria-expanded={aberto}
                    aria-controls={id}
                    onClick={() => setGrupoAbertoManual({ caminho, grupo: aberto ? null : grupo })}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-sidebar-accent/50",
                      contemAtivo && !aberto
                        ? "font-medium text-sidebar-accent-foreground"
                        : "text-sidebar-foreground/80",
                      destacado && "bg-primary/15",
                      recolhido && ITEM_RECOLHIDO,
                    )}
                  >
                    <Icon
                      aria-hidden="true"
                      className={cn(
                        "size-[18px] shrink-0",
                        contemAtivo ? "text-primary-glow" : "text-sidebar-foreground/55",
                      )}
                    />
                    <span className={cn("flex-1", recolhido && "md:sr-only")}>{grupo}</span>
                    {!aberto && veFeedbacks && itens.some((i) => i.to === "/mimo/feedbacks") && (
                      <MimoFeedbackNavIndicator />
                    )}
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "size-4 shrink-0 text-sidebar-foreground/55 transition-transform",
                        aberto && "rotate-180",
                        recolhido && "md:hidden",
                      )}
                    />
                  </button>
                </DicaMenu>
                <ul
                  id={id}
                  hidden={!aberto}
                  className="ml-4 mt-1 space-y-0.5 border-l border-sidebar-border pl-2"
                >
                  {itens.map((i) => (
                    <li key={i.to}>{renderLink(i, true)}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
        <div className="hidden border-t border-sidebar-border p-3 md:block">
          {!recolhido && (
            <div className="mb-2 rounded-lg border border-border bg-card/60 p-3">
              <p className="truncate text-sm font-medium">{nome}</p>
              <p className="mt-1 text-xs text-primary-glow">{cargo}</p>
            </div>
          )}
          <div ref={setVagaMenu} />
          <DicaMenu texto={recolhido && "Sair"}>
            <Button
              variant="ghost"
              className={cn("w-full justify-start", recolhido && "justify-center px-0")}
              onClick={sair}
            >
              <LogOut aria-hidden="true" />
              <span className={cn(recolhido && "sr-only")}>Sair</span>
            </Button>
          </DicaMenu>
        </div>
      </aside>
      <main className="min-w-0 flex-1">
        {navegando && (
          <div
            role="progressbar"
            aria-label="Abrindo menu MiMo"
            className="sticky top-0 z-20 -mb-1 h-1 bg-primary motion-safe:animate-pulse"
          />
        )}
        <div
          data-mimo-toolbar
          className="flex items-center justify-between border-b border-border px-4 py-3 md:hidden"
        >
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{nome}</p>
            <p className="text-xs text-primary-glow">{cargo}</p>
          </div>
          <div className="flex items-center">
            <div ref={setVagaCelular} />
            <Button variant="ghost" size="icon" onClick={sair} aria-label="Sair">
              <LogOut />
            </Button>
          </div>
        </div>
        {permitido ? (
          <Suspense fallback={<MimoCarregando />}>
            <Outlet />
          </Suspense>
        ) : (
          <p className="p-6 text-muted-foreground">Abrindo uma página do seu cargo…</p>
        )}
      </main>
      {/* Em Leads, a fila fica no cabeçalho da página e o feedback no menu: nada cobre a conversa. */}
      {!emLeads && podeAbrirPagina(papel, "/mimo/leads") && (
        <MimoLeadsEspera dispensados={dispensados} onDispensar={setDispensados} />
      )}
      <MimoFeedbackButton
        vaga={emLeads ? (celular ? vagaCelular : vagaMenu) : null}
        soIcone={emLeads && (celular || recolhido)}
      />
      <MimusChat rota={caminho} />
    </div>
  );
}
