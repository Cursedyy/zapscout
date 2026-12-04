import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";

import appCss from "../styles.css?url";
import { SessionBootstrap } from "@/components/session-bootstrap";
import { MimoFormLoadError } from "@/components/mimo-form-load-error";
import { RouteProgress } from "@/components/route-progress";
import { ClickRipple } from "@/components/click-ripple";
import { Toaster } from "@/components/ui/sonner";
import { AvisoVersaoNova } from "@/components/aviso-versao-nova";
import { RouteFavicons } from "@/components/route-favicons";
import { ehCaminhoMimo } from "@/components/mimo-tela-carregando";
import { TEMA_MIMO } from "@/lib/mimo-tema";

function NotFoundComponent() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  if (pathname.replace(/\/+$/, "") === "/influenciadores") return <MimoFormLoadError />;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="max-w-lg rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Não foi possível carregar esta área
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Seus dados continuam protegidos. Tente novamente; se persistir, volte ao painel e continue usando as outras páginas.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Tentar novamente
          </button>
          <a
            href="/app"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Voltar ao painel
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: ({ matches }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "ZapScout" },
      { name: "twitter:card", content: "summary_large_image" },
      // Enquanto o MiMo carrega, as páginas dele ainda não definiram título.
      {
        title: matches.some((m) => m.pathname.startsWith("/mimo"))
          ? "MiMo Esse Pode"
          : "ZapScouter prospecção automatizada",
      },
      { property: "og:title", content: "ZapScouter prospecção automatizada" },
      { name: "twitter:title", content: "ZapScouter prospecção automatizada" },
      { name: "description", content: "ZapScout automatiza a prospecção de clientes via WhatsApp, integrando Google Maps e IA." },
      { property: "og:description", content: "ZapScout automatiza a prospecção de clientes via WhatsApp, integrando Google Maps e IA." },
      { name: "twitter:description", content: "ZapScout automatiza a prospecção de clientes via WhatsApp, integrando Google Maps e IA." },
      { property: "og:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/bc6e09cb-263d-406a-a699-3023010d0806/id-preview-081cfc45--20f307c2-3309-44e4-9aec-4535cdcee2be.lovable.app-1779217705691.png" },
      { name: "twitter:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/bc6e09cb-263d-406a-a699-3023010d0806/id-preview-081cfc45--20f307c2-3309-44e4-9aec-4535cdcee2be.lovable.app-1779217705691.png" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

const reducedMotionBootstrap = `(function(){try{var m=localStorage.getItem('zapscout:reduced-motion')||'auto';var r=m==='on'||(m==='auto'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);if(r)document.documentElement.classList.add('reduce-motion');}catch(e){}})();`;

function RootShell({ children }: { children: React.ReactNode }) {
  // Tema MiMo já no HTML do servidor: o primeiro quadro de /mimo nasce creme, sem
  // piscar o fundo escuro. Segue a rota resolvida para não tingir a página anterior
  // durante uma navegação.
  const mimo = useRouterState({
    select: (s) => ehCaminhoMimo((s.resolvedLocation ?? s.location).pathname),
  });
  return (
    <html lang="pt-BR" data-theme={mimo ? TEMA_MIMO : undefined}>
      <head>
        <HeadContent />
        <RouteFavicons />
        <script dangerouslySetInnerHTML={{ __html: reducedMotionBootstrap }} />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <SessionBootstrap />
      <RouteProgress />
      <ClickRipple />
      <Outlet />
      <Toaster richColors position="top-center" />
      <AvisoVersaoNova />
    </QueryClientProvider>
  );
}
