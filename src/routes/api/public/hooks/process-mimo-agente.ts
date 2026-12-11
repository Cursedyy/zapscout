import { createFileRoute } from "@tanstack/react-router";
import { gateCronHook } from "@/lib/hook-gate.server";
export const Route = createFileRoute("/api/public/hooks/process-mimo-agente")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const gate = await gateCronHook(request, "process-mimo-agente");
        if (gate) return gate;
        try {
          const { executarAgenteMimo } = await import("@/lib/mimo-agente-worker.server");
          const resultado = await executarAgenteMimo();
          // Agente das redes (respostas às campanhas, pelos chips de disparo): só quando o
          // agente de atendimento não tinha nada a fazer, e uma falha dele não derruba este.
          let redes: string | undefined;
          if (resultado === "ocioso") {
            try {
              const { executarRedesMimo } = await import("@/lib/mimo-redes-agente.server");
              redes = await executarRedesMimo();
            } catch {
              redes = "falhou";
            }
          }
          return Response.json(
            { resultado, ...(redes ? { redes } : {}) },
            { headers: { "Cache-Control": "no-store" } },
          );
        } catch {
          return Response.json(
            { erro: "agente_processamento_falhou" },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
