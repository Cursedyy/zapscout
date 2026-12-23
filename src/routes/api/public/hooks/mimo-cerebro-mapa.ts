import { createFileRoute } from "@tanstack/react-router";
import { gateCronHook } from "@/lib/hook-gate.server";

/** O computador do cofre envia o mapa sozinho quando uma nota muda (_sistema/sincronizar.mjs, no cofre). */
export const Route = createFileRoute("/api/public/hooks/mimo-cerebro-mapa")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const gate = await gateCronHook(request, "mimo-cerebro-mapa", "MIMO_CEREBRO_ENVIO_SECRET");
        if (gate) return gate;
        const { receberMapaCerebro } = await import("@/lib/mimo-cerebro-mapa.server");
        return receberMapaCerebro(request);
      },
    },
  },
});
