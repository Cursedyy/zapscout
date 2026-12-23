import { QueryClient } from "@tanstack/react-query";
import { createRouter, useRouterState, type ErrorComponentProps } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { PageLoading } from "./components/page-loading";
import { MimoFormLoadError } from "./components/mimo-form-load-error";
import { ehCaminhoMimo } from "./components/mimo-tela-carregando";

export function DefaultErrorComponent({ error }: ErrorComponentProps) {
  console.error(error);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  if (pathname.replace(/\/+$/, "") === "/influenciadores") return <MimoFormLoadError />;
  return (
    <div className="m-4 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-foreground">
      <div className="font-medium text-destructive">Não foi possível carregar esta seção.</div>
      <div className="mt-1 text-muted-foreground">
        Atualize a página ou tente novamente em instantes.
      </div>
    </div>
  );
}

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Dados frescos por 5 min — corta refetches redundantes ao navegar entre páginas
        staleTime: 5 * 60_000,
        gcTime: 10 * 60_000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: "always",
        retry: 1,
      },
      mutations: { retry: 0 },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPendingComponent: PageLoading,
    defaultErrorComponent: DefaultErrorComponent,
    // Pré-carrega a rota assim que o usuário passa o mouse / toca no link
    defaultPreload: "intent",
    // Deixa o React Query controlar o cache; o router não revalida em background
    defaultPreloadStaleTime: 0,
    defaultPreloadGcTime: 30_000,
  });

  // Baixa o código da tela MiMo enquanto o acesso é conferido, em vez de só depois.
  if (typeof window !== "undefined" && ehCaminhoMimo(window.location.pathname))
    for (const { routeId } of router.matchRoutes(window.location.pathname))
      void Promise.resolve(router.loadRouteChunk(router.routesById[routeId])).catch(() => {
        // A navegação normal tenta de novo e mostra o erro.
      });

  return router;
};
